import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CouponDocument, PublicCoupon } from '../common/types/campaign.types.js';
import { isExpiredInLima, nowIsoUtc } from '../common/utils/date.util.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { isValidCouponCodeFormat, toPublicCoupon } from './coupon-code.util.js';

@Injectable()
export class CouponsService {
  constructor(private readonly firebaseService: FirebaseService) {}

  async getCouponByCode(code: string): Promise<PublicCoupon> {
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

    return toPublicCoupon(snapshot.data() as CouponDocument);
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

  async redeemCoupon(code: string, redeemedBy: string): Promise<PublicCoupon> {
    if (!isValidCouponCodeFormat(code)) {
      throw new BadRequestException('Malformed coupon code');
    }

    const db = this.firebaseService.firestore;
    const docRef = db.collection('coupons').doc(code);

    return db.runTransaction(async (tx) => {
      const snapshot = await tx.get(docRef);
      if (!snapshot.exists) {
        throw new NotFoundException('Coupon not found');
      }

      const data = snapshot.data() as CouponDocument;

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
  }
}
