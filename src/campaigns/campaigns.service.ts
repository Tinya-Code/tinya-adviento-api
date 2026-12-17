import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { SessionUser } from '../common/types/auth.types.js';
import {
  CampaignDocument,
  CouponDocument,
  DayContent,
  PublicCampaignResponse,
  PublicCampaignSummary,
  PublicCoupon,
  sanitizeCampaignConfig,
} from '../common/types/campaign.types.js';
import {
  addDaysToIsoDate,
  campaignEndISO,
  nowIsoUtc,
} from '../common/utils/date.util.js';
import {
  benefitLabel,
  generateCouponCode,
  toPublicCoupon,
} from '../coupons/coupon-code.util.js';
import { FirebaseService } from '../firebase/firebase.service.js';

export interface OpenDayResponse {
  openedDays: number[];
  coupon?: PublicCoupon;
}

@Injectable()
export class CampaignsService {
  constructor(private readonly firebaseService: FirebaseService) {}

  private async isTenantSuspended(tenantId?: string): Promise<boolean> {
    if (!tenantId) {
      return false;
    }
    const tenantsCol = this.firebaseService.firestore.collection(
      'tenants',
    ) as {
      doc?: (id: string) => {
        get: () => Promise<{ exists: boolean; data: () => unknown }>;
      };
    };
    if (typeof tenantsCol?.doc !== 'function') {
      return false;
    }
    const snap = await tenantsCol.doc(tenantId).get();
    if (!snap?.exists) {
      return false;
    }
    const status = (snap.data() as { status?: unknown } | undefined)?.status;
    return status === 'suspended';
  }

  /**
   * Public business directory (`GET /public/campaigns`, multi-tenant-links S3):
   * returns only `status === 'live'` campaigns with their public slug, name and logo,
   * excluding suspended tenants.
   */
  async listLiveCampaigns(): Promise<PublicCampaignSummary[]> {
    const snap = await this.firebaseService.firestore
      .collection('campaigns')
      .where('status', '==', 'live')
      .get();

    const liveCampaigns = snap.docs
      .map((doc) => doc.data() as CampaignDocument)
      .filter(
        (c) =>
          c.status === 'live' &&
          typeof c.slug === 'string' &&
          c.slug.trim() !== '',
      );

    const uniqueTenantIds = Array.from(
      new Set(
        liveCampaigns
          .map((c) => c.tenantId?.trim())
          .filter((tid): tid is string => Boolean(tid)),
      ),
    );
    const suspendedChecks = await Promise.all(
      uniqueTenantIds.map(
        async (tid) => [tid, await this.isTenantSuspended(tid)] as const,
      ),
    );
    const suspendedTenantIds = new Set(
      suspendedChecks
        .filter(([, suspended]) => suspended)
        .map(([tid]) => tid),
    );

    return liveCampaigns
      .filter(
        (c) => !c.tenantId || !suspendedTenantIds.has(c.tenantId.trim()),
      )
      .map((c) => {
        const negocio = c.config?.negocio as
          | { nombre?: unknown; logo?: unknown }
          | undefined;
        const nombre =
          typeof negocio?.nombre === 'string' && negocio.nombre.trim() !== ''
            ? negocio.nombre
            : c.slug;
        const logo =
          typeof negocio?.logo === 'string' && negocio.logo.trim() !== ''
            ? negocio.logo
            : '🎄';
        return { slug: c.slug, nombre, logo };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }

  /**
   * `clientId` opcional: la ruta pública no lleva identidad (sin guard), así
   * que sin clientId se omite la query de `opens` y `openedDays` queda `[]`.
   */
  async getPublicCampaignBySlug(
    slug: string,
    clientId?: string,
  ): Promise<PublicCampaignResponse> {
    const campaignDoc = await this.findCampaignBySlug(slug);
    if (!campaignDoc) {
      throw new NotFoundException('Campaign not found');
    }

    if (await this.isTenantSuspended(campaignDoc.tenantId)) {
      throw new NotFoundException('Campaign not found');
    }

    let openedDays: number[] = [];
    if (clientId) {
      const opensSnap = await this.firebaseService.firestore
        .collection('campaigns')
        .doc(campaignDoc.slug)
        .collection('opens')
        .doc(clientId)
        .get();

      openedDays = opensSnap.exists
        ? (((opensSnap.data() as { days?: number[] }).days ?? []) as number[])
        : [];
    }

    return {
      id: campaignDoc.id,
      slug: campaignDoc.slug,
      status: campaignDoc.status,
      // adviento-config-cleanup S8: tenant binding for the client guard.
      ...(campaignDoc.tenantId ? { tenantId: campaignDoc.tenantId } : {}),
      config: sanitizeCampaignConfig(campaignDoc.config),
      openedDays,
    };
  }

  async openDay(
    campaignId: string,
    rawDay: string,
    caller: SessionUser,
  ): Promise<OpenDayResponse> {
    const day = Number(rawDay);
    if (!Number.isInteger(day) || day < 1) {
      throw new BadRequestException('Invalid day');
    }

    const campaignDoc = await this.findCampaignById(campaignId);
    if (!campaignDoc) {
      throw new NotFoundException('Campaign not found');
    }

    // S11a: caller-tenant vs campaign-tenant — a cross-tenant campaign is
    // invisible (404, no existence leak). Legacy sessions without tenant and
    // superadmins are not blocked; campaigns without tenantId are legacy too.
    if (
      caller.role !== 'superadmin' &&
      caller.tenantId &&
      campaignDoc.tenantId &&
      caller.tenantId !== campaignDoc.tenantId
    ) {
      throw new NotFoundException('Campaign not found');
    }

    const totalDias = campaignDoc.config?.calendario?.totalDias ?? 0;
    if (day > totalDias) {
      throw new BadRequestException('Invalid day');
    }

    const db = this.firebaseService.firestore;
    const campaignRef = db.collection('campaigns').doc(campaignDoc.slug);
    const opensRef = campaignRef.collection('opens').doc(caller.id);
    const daySubDocRef = campaignRef.collection('days').doc(String(day));
    const couponsRef = db.collection('coupons');

    return db.runTransaction(async (tx) => {
      const [opensSnap, daySubSnap] = await Promise.all([
        tx.get(opensRef),
        tx.get(daySubDocRef),
      ]);

      const existingDays = opensSnap.exists
        ? (((opensSnap.data() as { days?: number[] }).days ?? []) as number[])
        : [];

      const dayContent: DayContent | undefined =
        campaignDoc.config?.dias?.[String(day)] ??
        (daySubSnap.exists ? (daySubSnap.data() as DayContent) : undefined);

      let coupon: PublicCoupon | undefined;

      if (dayContent?.tipo === 'cupon') {
        const existingCouponQuery = couponsRef
          .where('campaignId', '==', campaignDoc.id)
          .where('day', '==', day)
          .where('clientId', '==', caller.id)
          .limit(1);

        const existingCouponSnap = await tx.get(existingCouponQuery);

        if (!existingCouponSnap.empty) {
          coupon = toPublicCoupon(
            existingCouponSnap.docs[0].data() as CouponDocument,
          );
        } else {
          const code = generateCouponCode(
            campaignDoc.config?.negocio?.prefijo,
            day,
          );
          const calendario = campaignDoc.config?.calendario;
          const fechaInicio = calendario?.fechaInicio;
          // S11d fail-loud: a coupon day without a campaign start date can
          // not compute validFrom — 400 (misconfigured campaign), never a 500.
          if (typeof fechaInicio !== 'string' || fechaInicio.trim() === '') {
            throw new BadRequestException('Campaign has no start date');
          }
          const validFrom = addDaysToIsoDate(fechaInicio, day - 1);
          const defaultValidUntil =
            calendario && typeof calendario.fechaInicio === 'string' && calendario.fechaInicio.trim() !== ''
              ? campaignEndISO(calendario)
              : undefined;
          const rawValidUntil = dayContent.vence || defaultValidUntil;
          const validUntil =
            typeof rawValidUntil === 'string' && rawValidUntil.trim() !== ''
              ? rawValidUntil
              : undefined;

          const newCoupon: CouponDocument = {
            code,
            campaignId: campaignDoc.id,
            ...(campaignDoc.tenantId ? { tenantId: campaignDoc.tenantId } : {}),
            day,
            status: 'issued',
            clientId: caller.id,
            validFrom,
            ...(validUntil ? { validUntil } : {}),
            titulo: dayContent.titulo ?? '',
            beneficio: benefitLabel(dayContent.discount, dayContent.beneficio),
            ...(dayContent.condiciones
              ? { condiciones: dayContent.condiciones }
              : {}),
            issuedAt: nowIsoUtc(),
          };

          tx.set(couponsRef.doc(code), newCoupon);
          coupon = toPublicCoupon(newCoupon);
        }
      }

      const nextOpenedDays = existingDays.includes(day)
        ? existingDays
        : [...existingDays, day].sort((a, b) => a - b);

      tx.set(opensRef, { days: nextOpenedDays }, { merge: true });

      return {
        openedDays: nextOpenedDays,
        ...(coupon ? { coupon } : {}),
      };
    });
  }

  private async findCampaignBySlug(
    slug: string,
  ): Promise<CampaignDocument | null> {
    const db = this.firebaseService.firestore;
    const direct = await db.collection('campaigns').doc(slug).get();
    if (direct.exists) {
      return direct.data() as CampaignDocument;
    }

    const querySnap = await db
      .collection('campaigns')
      .where('slug', '==', slug)
      .limit(1)
      .get();

    return querySnap.empty
      ? null
      : (querySnap.docs[0].data() as CampaignDocument);
  }

  private async findCampaignById(
    id: string,
  ): Promise<CampaignDocument | null> {
    const db = this.firebaseService.firestore;
    const direct = await db.collection('campaigns').doc(id).get();
    if (direct.exists) {
      return direct.data() as CampaignDocument;
    }

    const querySnap = await db
      .collection('campaigns')
      .where('id', '==', id)
      .limit(1)
      .get();

    return querySnap.empty
      ? null
      : (querySnap.docs[0].data() as CampaignDocument);
  }
}
