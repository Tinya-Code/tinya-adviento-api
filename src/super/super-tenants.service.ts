import { HttpStatus, Injectable } from '@nestjs/common';
import { buildDefaultCampaign } from '../campaigns/default-campaign.factory.js';
import type { CampaignStatus } from '../common/types/campaign.types.js';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { nowIsoUtc } from '../common/utils/date.util.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { paginate } from '../common/envelope/envelope.js';
import { CreateTenantDto, UpdateTenantDto } from './dto/tenant.dto.js';

export interface TenantRecord {
  id: string;
  name: string;
  status: string;
  createdAt: string;
}

/**
 * Optional identity for a new tenant. Omitted, Firestore and
 * `buildDefaultCampaign` generate both, which is what `POST /super/tenants`
 * does; the seed passes its documented `SEED_TENANT_ID`/`SEED_CAMPAIGN_SLUG`
 * so a re-run lands on the same documents while still going through this
 * service.
 */
export interface CreateTenantOptions {
  /** Explicit tenant document id. */
  id?: string;
  /** Explicit slug for the default draft campaign. */
  campaignSlug?: string;
  /** Initial status for the default campaign (defaults to 'draft'). */
  campaignStatus?: CampaignStatus;
}

/** Query params accepted by `listTenants` (multitenant-scope S1). */
export interface ListTenantsParams {
  /** Case-insensitive substring match on the tenant name. */
  search?: string;
  /** Maximum number of items to return. */
  limit?: number;
  /** Id of the last item of the previous page (start after it). */
  cursor?: string;
}

/** Paginated page of tenants: `{ data, meta: { total, nextCursor } }` (S7). */
export interface TenantPage {
  data: TenantRecord[];
  meta: { total: number; nextCursor: string | null };
}

@Injectable()
export class SuperTenantsService {
  constructor(private readonly firebaseService: FirebaseService) {}

  private get collection() {
    return this.firebaseService.firestore.collection('tenants');
  }

  async listTenants(params?: ListTenantsParams): Promise<TenantPage> {
    const snap = await this.collection.get();
    let records = snap.docs.map((doc) =>
      this.toRecord(doc.id, doc.data() as Record<string, unknown>),
    );

    // Search: case-insensitive substring match on the tenant name.
    if (params?.search) {
      const term = params.search.toLowerCase().trim();
      if (term) {
        records = records.filter((r) => r.name.toLowerCase().includes(term));
      }
    }

    const total = records.length;

    const page = paginate(records, { limit: params?.limit, cursor: params?.cursor }, (r) => r.id);

    return page;
  }

  async getTenant(key: string): Promise<TenantRecord> {
    const doc = await this.collection.doc(key).get();
    if (!doc.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Tenant not found',
      });
    }
    return this.toRecord(doc.id, doc.data() as Record<string, unknown>);
  }

  async createTenant(
    dto: CreateTenantDto,
    options?: CreateTenantOptions,
  ): Promise<TenantRecord> {
    const db = this.firebaseService.firestore;
    const docRef = options?.id
      ? this.collection.doc(options.id)
      : this.collection.doc();
    const record: TenantRecord = {
      id: docRef.id,
      name: dto.name,
      status: dto.status ?? 'active',
      createdAt: nowIsoUtc(),
    };
    await docRef.set(record);

    // Ensure every new tenant starts with a default campaign
    const defaultCampaign = buildDefaultCampaign({
      tenantId: record.id,
      tenantName: record.name,
      slug: options?.campaignSlug,
      status: options?.campaignStatus ?? 'draft',
    });
    await db
      .collection('campaigns')
      .doc(defaultCampaign.slug)
      .set(defaultCampaign);

    return record;
  }

  async updateTenant(
    key: string,
    dto: UpdateTenantDto,
  ): Promise<TenantRecord> {
    const docRef = this.collection.doc(key);
    const existing = await docRef.get();
    if (!existing.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    const current = this.toRecord(
      key,
      existing.data() as Record<string, unknown>,
    );
    const updated: TenantRecord = {
      id: key,
      name: dto.name ?? current.name,
      status: dto.status ?? current.status,
      createdAt: current.createdAt,
    };

    await docRef.set(updated);

    // S9 — propagate a tenant rename to the campaign's `config.negocio.nombre`.
    // Lookup mirrors `resolveTenantCampaign`: one campaign per tenant, best-effort.
    if (updated.name !== current.name) {
      const snap = await this.firebaseService.firestore
        .collection('campaigns')
        .where('tenantId', '==', key)
        .limit(1)
        .get();
      if (!snap.empty) {
        await snap.docs[0].ref.update({ 'config.negocio.nombre': updated.name });
      }
    }

    return updated;
  }

  /**
   * Explicit field pick: legacy documents may still carry removed keys
   * (e.g. `plan`, dropped in admin-product-pass S7) and must not leak.
   */
  private toRecord(id: string, data: Record<string, unknown>): TenantRecord {
    const str = (value: unknown, fallback: string): string =>
      typeof value === 'string' ? value : fallback;
    return {
      id,
      name: str(data['name'], ''),
      status: str(data['status'], 'active'),
      createdAt: str(data['createdAt'], ''),
    };
  }

  /**
   * S6 logical delete: flag the tenant as `suspended` instead of removing
   * the document. Data survives (users, campaign, coupons stay attached),
   * there is no cross-collection cascade to fail halfway, and the previous
   * active-admin/campaign 409 guard is gone by construction — nothing is
   * destroyed. Reversible with `PATCH :key { status: 'active' }`.
   */
  async deleteTenant(key: string): Promise<void> {
    const docRef = this.collection.doc(key);
    const existing = await docRef.get();
    if (!existing.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    await docRef.set({ status: 'suspended' }, { merge: true });
  }
}
