import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AdminProvisioningService } from '../auth/admin-provisioning.service.js';
import { buildDefaultCampaign } from '../campaigns/default-campaign.factory.js';
import { nowIsoUtc } from '../common/utils/date.util.js';
import { FirebaseService } from '../firebase/firebase.service.js';

/**
 * Admin seeded alongside the superadmin so a real admin login can be exercised
 * end to end. Override with `SEED_ADMIN_EMAIL`.
 */
export const DEFAULT_SEED_ADMIN_EMAIL = 'alejandroleonpedro7@gmail.com';

export interface SeedResult {
  tenantId: string;
  campaignSlug: string;
  superadminUid: string;
  superadminEmail: string;
  adminUid: string;
  adminEmail: string;
}

@Injectable()
export class SeedService implements OnModuleInit {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    private readonly firebaseService: FirebaseService,
    private readonly configService: ConfigService,
    private readonly adminProvisioning: AdminProvisioningService,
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
        `Seed completed: tenant=${result.tenantId}, campaign=${result.campaignSlug}, superadmin=${result.superadminEmail}, admin=${result.adminEmail}`,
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

    // Second admin, gated the same way: a default password would be a
    // permanently guessable account on a live tenant.
    const adminEmail =
      this.configService.get<string>('SEED_ADMIN_EMAIL') ??
      DEFAULT_SEED_ADMIN_EMAIL;
    const adminPassword = this.configService.get<string>('SEED_ADMIN_PASSWORD');
    if (!adminPassword) {
      throw new Error(
        'SEED_ADMIN_PASSWORD is not set: refusing to seed the admin with a default password. Set the variable before running the seed.',
      );
    }
    const adminName =
      this.configService.get<string>('SEED_ADMIN_NAME') ?? 'Admin';

    const db = this.firebaseService.firestore;

    // 1. Ensure default tenant exists
    const tenantRef = db.collection('tenants').doc(tenantId);
    const tenantSnap = await tenantRef.get();
    if (!tenantSnap.exists) {
      await tenantRef.set({
        id: tenantId,
        name: tenantName,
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
        defaultCampaign.config?.dias ?? {},
      )) {
        batch.set(campaignRef.collection('days').doc(dayKey), dayContent);
      }
      await batch.commit();
    }

    // 3. Ensure superadmin exists in Firebase Auth + custom claims + users/{uid}
    const superadmin = await this.adminProvisioning.ensureAdmin({
      email,
      name,
      role: 'superadmin',
      tenantId,
      password,
    });

    // 4. Ensure the seeded admin exists, so a real admin login can be tested.
    const admin = await this.adminProvisioning.ensureAdmin({
      email: adminEmail,
      name: adminName,
      role: 'admin',
      tenantId,
      password: adminPassword,
    });

    return {
      tenantId,
      campaignSlug,
      superadminUid: superadmin.uid,
      superadminEmail: email,
      adminUid: admin.uid,
      adminEmail,
    };
  }
}
