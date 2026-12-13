import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserDocument } from '../auth/identity-resolution.service.js';
import { hashPassword } from '../auth/password.util.js';
import { buildDefaultCampaign } from '../campaigns/default-campaign.factory.js';
import { nowIsoUtc } from '../common/utils/date.util.js';
import { FirebaseService } from '../firebase/firebase.service.js';

export interface SeedResult {
  tenantId: string;
  campaignSlug: string;
  superadminUid: string;
  superadminEmail: string;
}

@Injectable()
export class SeedService implements OnModuleInit {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    private readonly firebaseService: FirebaseService,
    private readonly configService: ConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.configService.get<string>('SEED_ON_BOOT') !== 'true') {
      return;
    }

    if (!this.firebaseService.getStatus().configured) {
      this.logger.warn(
        'SEED_ON_BOOT is true, but Firebase is not configured; skipping seed.',
      );
      return;
    }

    try {
      const result = await this.runSeed();
      this.logger.log(
        `Seed completed: tenant=${result.tenantId}, campaign=${result.campaignSlug}, superadmin=${result.superadminEmail}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`SEED_ON_BOOT failed (non-fatal): ${message}`);
    }
  }

  async runSeed(): Promise<SeedResult> {
    const tenantId =
      this.configService.get<string>('SEED_TENANT_ID') ?? 't_aviento';
    const tenantName =
      this.configService.get<string>('SEED_TENANT_NAME') ?? 'Adviento';
    const campaignSlug =
      this.configService.get<string>('SEED_CAMPAIGN_SLUG') ?? 'aviento';
    const email =
      this.configService.get<string>('SEED_SUPERADMIN_EMAIL') ??
      'superadmin@adviento.local';
    const password = this.configService.get<string>('SEED_SUPERADMIN_PASSWORD');
    if (!password) {
      throw new Error(
        'SEED_SUPERADMIN_PASSWORD is not set: refusing to seed the superadmin with a default password. Set the variable before running the seed.',
      );
    }
    const name =
      this.configService.get<string>('SEED_SUPERADMIN_NAME') ?? 'Super Admin';

    const db = this.firebaseService.firestore;

    // 1. Ensure default tenant exists
    const tenantRef = db.collection('tenants').doc(tenantId);
    const tenantSnap = await tenantRef.get();
    if (!tenantSnap.exists) {
      await tenantRef.set({
        id: tenantId,
        name: tenantName,
        plan: 'pro',
        status: 'active',
        createdAt: nowIsoUtc(),
      });
    }

    // 2. Ensure default live campaign exists
    const campaignRef = db.collection('campaigns').doc(campaignSlug);
    const campaignSnap = await campaignRef.get();
    if (!campaignSnap.exists) {
      const defaultCampaign = buildDefaultCampaign({
        tenantId,
        tenantName,
        slug: campaignSlug,
        status: 'live',
      });
      await campaignRef.set(defaultCampaign);

      // Sync sample days to subcollection for admin days endpoints
      const batch = db.batch();
      for (const [dayKey, dayContent] of Object.entries(
        defaultCampaign.config.dias,
      )) {
        batch.set(campaignRef.collection('days').doc(dayKey), dayContent);
      }
      await batch.commit();
    }

    // 3. Ensure superadmin exists in Firebase Auth + custom claims + users/{uid}
    let uid: string;
    try {
      const existingAuthUser =
        await this.firebaseService.auth.getUserByEmail(email);
      uid = existingAuthUser.uid;
    } catch {
      const createdAuthUser = await this.firebaseService.auth.createUser({
        email,
        password,
        displayName: name,
      });
      uid = createdAuthUser.uid;
    }

    await this.firebaseService.auth.setCustomUserClaims(uid, {
      role: 'superadmin',
      tenantId,
    });

    const userRef = db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      const userDoc: UserDocument = {
        email,
        name,
        role: 'superadmin',
        tenantId,
        active: true,
        passwordHash: hashPassword(password),
      };
      await userRef.set(userDoc);
    }

    return {
      tenantId,
      campaignSlug,
      superadminUid: uid,
      superadminEmail: email,
    };
  }
}
