import {
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { SessionUser } from '../common/types/auth.types.js';
import {
  CouponDocument,
  PublicCoupon,
} from '../common/types/campaign.types.js';
import { toPublicCoupon } from '../coupons/coupon-code.util.js';
import { CouponsService } from '../coupons/coupons.service.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { resolveTenantCampaign } from './admin-campaign.helper.js';
import { paginate, type EnvelopeList } from '../common/envelope/envelope.js';

export interface AdminCoupon extends PublicCoupon {
  clientId: string;
  issuedAt: string;
  expiresAt?: string;
  usedAt?: string;
}

export interface RedemptionItem {
  id: string;
  couponId: string;
  redeemedBy: string;
  at: string;
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

@Injectable()
export class AdminCouponsService {
  constructor(
    private readonly firebaseService: FirebaseService,
    private readonly couponsService: CouponsService,
  ) {}

  async listCoupons(
    user: SessionUser,
    requestedTenantId?: string,
    params?: { limit?: number; cursor?: string },
  ): Promise<EnvelopeList<AdminCoupon>> {
    const campaign = await resolveTenantCampaign(
      this.firebaseService,
      user,
      requestedTenantId,
    );

    const snap = await this.firebaseService.firestore
      .collection('coupons')
      .where('campaignId', '==', campaign.id)
      .get();

    const records = snap.docs
      .map((doc) => this.toAdminCoupon(doc.data() as CouponDocument))
      .sort((a, b) => a.day - b.day);

    return paginate(records, params, (c) => c.code);
  }

  async getCoupon(
    user: SessionUser,
    key: string,
    requestedTenantId?: string,
  ): Promise<AdminCoupon> {
    const campaign = await resolveTenantCampaign(
      this.firebaseService,
      user,
      requestedTenantId,
    );

    const doc = await this.firebaseService.firestore
      .collection('coupons')
      .doc(key)
      .get();

    if (!doc.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Coupon not found',
      });
    }

    const data = doc.data() as CouponDocument;
    if (data.campaignId !== campaign.id) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Coupon not found',
      });
    }

    return this.toAdminCoupon(data);
  }

  async redeemCoupon(
    user: SessionUser,
    code: string,
    requestedTenantId?: string,
  ): Promise<PublicCoupon> {
    const campaign = await resolveTenantCampaign(
      this.firebaseService,
      user,
      requestedTenantId,
    );

    return this.couponsService.redeemCoupon(code, user.id, {
      skipOwnerCheck: true,
      expectedCampaignId: campaign.id,
    });
  }

  async updateCouponStatus(
    user: SessionUser,
    key: string,
    status: 'issued' | 'redeemed',
    requestedTenantId?: string,
  ): Promise<PublicCoupon> {
    const campaign = await resolveTenantCampaign(
      this.firebaseService,
      user,
      requestedTenantId,
    );

    const docRef = this.firebaseService.firestore.collection('coupons').doc(key);
    const snapshot = await docRef.get();
    if (!snapshot.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Coupon not found',
      });
    }

    const data = snapshot.data() as CouponDocument;
    if (data.campaignId !== campaign.id) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Coupon not found',
      });
    }

    // Redeeming reuses the single redemption logic (409/410/404, redeemedAt/redeemedBy).
    if (status === 'redeemed') {
      return this.couponsService.redeemCoupon(data.code, user.id, {
        skipOwnerCheck: true,
        expectedCampaignId: campaign.id,
      });
    }

    // Issued: plain status change, clearing redemption metadata.
    await this.firebaseService.firestore.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists) {
        throw new NotFoundException('Coupon not found');
      }
      tx.update(docRef, {
        status: 'issued',
        redeemedAt: null,
        redeemedBy: null,
      });
    });

    return toPublicCoupon({
      ...data,
      status: 'issued',
    });
  }

  async listRedemptions(
    user: SessionUser,
    requestedTenantId?: string,
    params?: { limit?: number; cursor?: string },
  ): Promise<EnvelopeList<RedemptionItem>> {
    const campaign = await resolveTenantCampaign(
      this.firebaseService,
      user,
      requestedTenantId,
    );

    const snap = await this.firebaseService.firestore
      .collection('coupons')
      .where('campaignId', '==', campaign.id)
      .where('status', '==', 'redeemed')
      .get();

    const records = snap.docs
      .map((doc) => this.toRedemption(doc.data() as CouponDocument))
      .sort((a, b) => b.at.localeCompare(a.at));

    return paginate(records, params, (r) => r.id);
  }

  async getRedemption(
    user: SessionUser,
    key: string,
    requestedTenantId?: string,
  ): Promise<RedemptionItem> {
    const campaign = await resolveTenantCampaign(
      this.firebaseService,
      user,
      requestedTenantId,
    );

    const doc = await this.firebaseService.firestore
      .collection('coupons')
      .doc(key)
      .get();

    if (!doc.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Redemption not found',
      });
    }

    const data = doc.data() as CouponDocument;
    if (data.campaignId !== campaign.id || data.status !== 'redeemed') {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Redemption not found',
      });
    }

    return this.toRedemption(data);
  }

  async exportRedemptionsCsv(
    user: SessionUser,
    requestedTenantId?: string,
  ): Promise<string> {
    const redemptions = await this.listRedemptions(user, requestedTenantId);
    const header = 'id,couponId,redeemedBy,at';
    const rows = redemptions.data.map((item) =>
      [
        escapeCsvCell(item.id),
        escapeCsvCell(item.couponId),
        escapeCsvCell(item.redeemedBy),
        escapeCsvCell(item.at),
      ].join(','),
    );
    return [header, ...rows].join('\n');
  }

  private toAdminCoupon(doc: CouponDocument): AdminCoupon {
    const base = toPublicCoupon(doc);
    return {
      ...base,
      clientId: doc.clientId,
      issuedAt: doc.issuedAt,
      ...(doc.validUntil ? { expiresAt: doc.validUntil } : {}),
      ...(doc.redeemedAt ? { usedAt: doc.redeemedAt } : {}),
    };
  }

  private toRedemption(doc: CouponDocument): RedemptionItem {
    return {
      id: doc.code,
      couponId: doc.code,
      redeemedBy: doc.redeemedBy ?? '',
      at: doc.redeemedAt ?? '',
    };
  }
}
