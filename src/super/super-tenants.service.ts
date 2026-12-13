import { HttpStatus, Injectable } from '@nestjs/common';
import { buildDefaultCampaign } from '../campaigns/default-campaign.factory.js';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { nowIsoUtc } from '../common/utils/date.util.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { CreateTenantDto, UpdateTenantDto } from './dto/tenant.dto.js';

export interface TenantRecord {
  id: string;
  name: string;
  status: string;
  createdAt: string;
}

@Injectable()
export class SuperTenantsService {
  constructor(private readonly firebaseService: FirebaseService) {}

  private get collection() {
    return this.firebaseService.firestore.collection('tenants');
  }

  async listTenants(): Promise<TenantRecord[]> {
    const snap = await this.collection.get();
    return snap.docs.map((doc) =>
      this.toRecord(doc.id, doc.data() as Record<string, unknown>),
    );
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

  async createTenant(dto: CreateTenantDto): Promise<TenantRecord> {
    const db = this.firebaseService.firestore;
    const docRef = this.collection.doc();
    const record: TenantRecord = {
      id: docRef.id,
      name: dto.name,
      status: dto.status ?? 'active',
      createdAt: nowIsoUtc(),
    };
    await docRef.set(record);

    // Ensure every new tenant starts with a default draft campaign
    const defaultCampaign = buildDefaultCampaign({
      tenantId: record.id,
      tenantName: record.name,
      status: 'draft',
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

  async deleteTenant(key: string): Promise<void> {
    const db = this.firebaseService.firestore;
    const docRef = this.collection.doc(key);
    const existing = await docRef.get();
    if (!existing.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    const [activeAdminsSnap, campaignsSnap] = await Promise.all([
      db
        .collection('users')
        .where('tenantId', '==', key)
        .where('active', '==', true)
        .limit(1)
        .get(),
      db.collection('campaigns').where('tenantId', '==', key).limit(1).get(),
    ]);

    if (!activeAdminsSnap.empty || !campaignsSnap.empty) {
      throw new AdminHttpException({
        status: HttpStatus.CONFLICT,
        message: 'Tenant cannot be deleted while it has active admins or a campaign',
      });
    }

    await docRef.delete();
  }
}
