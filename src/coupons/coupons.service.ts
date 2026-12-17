import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CampaignDocument,
  CouponDocument,
  PublicCoupon,
} from '../common/types/campaign.types.js';
import { isExpiredInLima, nowIsoUtc } from '../common/utils/date.util.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { isValidCouponCodeFormat, toPublicCoupon } from './coupon-code.util.js';

export interface RedeemCouponOptions {
  skipOwnerCheck?: boolean;
  expectedCampaignId?: string;
}

@Injectable()
export class CouponsService {
  constructor(private readonly firebaseService: FirebaseService) {}

  private async enrichWithBusinessInfo(
    coupon: PublicCoupon,
  ): Promise<PublicCoupon> {
    const campaignsCol = this.firebaseService.firestore.collection(
      'campaigns',
    ) as {
      where?: (
        field: string,
        op: string,
        val: unknown,
      ) => {
        limit: (n: number) => {
          get: () => Promise<{
            empty: boolean;
            docs: Array<{ data: () => unknown }>;
          }>;
        };
      };
    };
    if (typeof campaignsCol?.where !== 'function') {
      return coupon;
    }

    const snap = await campaignsCol
      .where('id', '==', coupon.campaignId)
      .limit(1)
      .get();
    if (snap.empty) {
      return coupon;
    }

    const campaign = snap.docs[0].data() as CampaignDocument;
    const rawName = campaign.config?.negocio?.['nombre'];
    const businessName =
      typeof rawName === 'string' && rawName.trim() !== ''
        ? rawName.trim()
        : undefined;
    const campaignSlug =
      typeof campaign.slug === 'string' && campaign.slug.trim() !== ''
        ? campaign.slug.trim()
        : undefined;

    return {
      ...coupon,
      ...(businessName ? { businessName } : {}),
      ...(campaignSlug ? { campaignSlug } : {}),
    };
  }

  /**
   * Reads a coupon by code. The client endpoint is owner-only (S3): staff
   * redemption goes through the tenant-scoped admin routes instead.
   */
  async getCouponByCode(code: string, callerId: string): Promise<PublicCoupon> {
    if (!isValidCouponCodeFormat(code)) {
      throw new BadRequestException('Malformed coupon code');
    }

    const snapshot = await this.firebaseService.firestore
      .collection('coupons')
      .doc(code)
      .get();

    if (!snapshot.exists) {
      throw new NotFoundException('Coupon not found');
    }

    const data = snapshot.data() as CouponDocument;
    if (data.clientId !== callerId) {
      throw new ForbiddenException('Coupon does not belong to this client');
    }

    return this.enrichWithBusinessInfo(toPublicCoupon(data));
  }

  async getWalletCoupons(
    campaignId: string,
    clientId: string,
  ): Promise<PublicCoupon[]> {
    const snapshot = await this.firebaseService.firestore
      .collection('coupons')
      .where('clientId', '==', clientId)
      .where('campaignId', '==', campaignId)
      .get();

    return snapshot.docs
      .map((doc) => toPublicCoupon(doc.data() as CouponDocument))
      .sort((a, b) => a.day - b.day);
  }

  async redeemCoupon(
    code: string,
    redeemedBy: string,
    options?: RedeemCouponOptions,
  ): Promise<PublicCoupon> {
    if (!isValidCouponCodeFormat(code)) {
      throw new BadRequestException('Malformed coupon code');
    }

    const db = this.firebaseService.firestore;
    const docRef = db.collection('coupons').doc(code);

    const redeemed = await db.runTransaction(async (tx) => {
      const snapshot = await tx.get(docRef);
      if (!snapshot.exists) {
        throw new NotFoundException('Coupon not found');
      }

      const data = snapshot.data() as CouponDocument;

      if (
        options?.expectedCampaignId &&
        data.campaignId !== options.expectedCampaignId
      ) {
        throw new NotFoundException('Coupon not found');
      }

      // Ownership precedes every status check (S3): a non-owner client
      // learns nothing about the coupon's state. Staff/admin redemptions
      // bypass client ownership after tenant-campaign resolution.
      if (!options?.skipOwnerCheck && data.clientId !== redeemedBy) {
        throw new ForbiddenException('Coupon does not belong to this client');
      }

      // Rule 2: redeemed check precedes expiry check
      if (data.status === 'redeemed') {
        throw new ConflictException({ redeemedAt: data.redeemedAt });
      }

      // Rule 3: expiry check in America/Lima
      if (isExpiredInLima(data.validUntil)) {
        throw new GoneException({ validUntil: data.validUntil });
      }

      const redeemedAt = nowIsoUtc();
      tx.update(docRef, {
        status: 'redeemed',
        redeemedAt,
        redeemedBy,
      });

      return toPublicCoupon({
        ...data,
        status: 'redeemed',
        redeemedAt,
        redeemedBy,
      });
    });

    return this.enrichWithBusinessInfo(redeemed);
  }
}
