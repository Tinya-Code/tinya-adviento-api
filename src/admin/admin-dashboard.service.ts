import { Injectable } from '@nestjs/common';
import { SessionUser } from '../common/types/auth.types.js';
import {
  CampaignDocument,
  CouponDocument,
} from '../common/types/campaign.types.js';
import { todayInLima } from '../common/utils/date.util.js';
import { FirebaseService } from '../firebase/firebase.service.js';

export interface DashboardStats {
  totalOpens: number;
  totalRedemptions: number;
  redeemedToday: number;
  redemptionRate: number;
  campaignSlug?: string;
}

@Injectable()
export class AdminDashboardService {
  constructor(private readonly firebaseService: FirebaseService) {}

  async getDashboard(
    user: SessionUser,
    requestedTenantId?: string,
  ): Promise<DashboardStats> {
    const db = this.firebaseService.firestore;
    const campaignsRef = db.collection('campaigns');

    const campaignsSnap =
      user.role === 'superadmin' && !requestedTenantId
        ? await campaignsRef.get()
        : await campaignsRef
            .where(
              'tenantId',
              '==',
              user.role === 'superadmin'
                ? requestedTenantId
                : (user.tenantId ?? '__none__'),
            )
            .get();

    const campaigns = campaignsSnap.docs.map(
      (doc) => doc.data() as CampaignDocument,
    );

    if (campaigns.length === 0) {
      return {
        totalOpens: 0,
        totalRedemptions: 0,
        redeemedToday: 0,
        redemptionRate: 0,
      };
    }

    const today = todayInLima();
    let totalOpens = 0;
    let totalRedemptions = 0;
    let redeemedToday = 0;

    await Promise.all(
      campaigns.map(async (campaign) => {
        const [opensSnap, redeemedSnap] = await Promise.all([
          campaignsRef.doc(campaign.slug).collection('opens').get(),
          db
            .collection('coupons')
            .where('campaignId', '==', campaign.id)
            .where('status', '==', 'redeemed')
            .get(),
        ]);

        for (const doc of opensSnap.docs) {
          const days = (doc.data() as { days?: number[] }).days ?? [];
          totalOpens += days.length;
        }

        for (const doc of redeemedSnap.docs) {
          totalRedemptions += 1;
          const coupon = doc.data() as CouponDocument;
          if (coupon.redeemedAt) {
            const redeemedDate = todayInLima(new Date(coupon.redeemedAt));
            if (redeemedDate === today) {
              redeemedToday += 1;
            }
          }
        }
      }),
    );

    const redemptionRate =
      totalOpens > 0
        ? Math.round((totalRedemptions / totalOpens) * 1000) / 10
        : 0;

    const singleSlug =
      campaigns.length === 1 && campaigns[0].slug
        ? campaigns[0].slug
        : undefined;

    return {
      totalOpens,
      totalRedemptions,
      redeemedToday,
      redemptionRate,
      ...(singleSlug ? { campaignSlug: singleSlug } : {}),
    };
  }
}
