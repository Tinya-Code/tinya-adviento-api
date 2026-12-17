import { Injectable, Logger, OnModuleInit, Type } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AdminProvisioningService } from '../auth/admin-provisioning.service.js';
import type { ProvisionAdminInput } from '../auth/admin-provisioning.service.js';
import { globalValidationPipe } from '../common/validation/global-validation.pipe.js';
import type { CampaignStatus } from '../common/types/campaign.types.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { SuperTenantsService } from '../super/super-tenants.service.js';
import { CreateSuperAdminDto } from '../super/dto/super-admin.dto.js';
import { CreateTenantDto } from '../super/dto/tenant.dto.js';

/**
 * Admin seeded alongside the superadmin so a real admin login can be exercised
 * end to end. Override with `SEED_ADMIN_EMAIL`.
 */
export const DEFAULT_SEED_ADMIN_EMAIL = 'admin@adviento.local';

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
    private readonly tenantsService: SuperTenantsService,
  ) {}

  /**
   * adviento-config-cleanup S5: runs a seed payload through the SAME
   * `globalValidationPipe` main.ts applies to HTTP traffic (whitelist +
   * forbidNonWhitelisted), so the seed can never write something the HTTP
   * layer would reject — and vice versa.
   */
  private async validateDto<T>(
    value: Record<string, unknown>,
    metatype: Type<T>,
  ): Promise<T> {
    return (await globalValidationPipe.transform(value, {
      type: 'body',
      metatype,
      data: '',
    })) as T;
  }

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
    if (password.length < 6) {
      throw new Error(
        'SEED_SUPERADMIN_PASSWORD must be at least 6 characters (Firebase Auth minimum).',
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
    if (adminPassword.length < 6) {
      throw new Error(
        'SEED_ADMIN_PASSWORD must be at least 6 characters (Firebase Auth minimum).',
      );
    }
    const adminName =
      this.configService.get<string>('SEED_ADMIN_NAME') ?? 'Admin';

    const rawCampaignStatus = this.configService
      .get<string>('SEED_CAMPAIGN_STATUS')
      ?.trim();
    if (
      rawCampaignStatus &&
      rawCampaignStatus !== 'draft' &&
      rawCampaignStatus !== 'live' &&
      rawCampaignStatus !== 'paused'
    ) {
      throw new Error(
        `Invalid SEED_CAMPAIGN_STATUS="${rawCampaignStatus}": expected draft, live, or paused.`,
      );
    }
    const campaignStatus = rawCampaignStatus
      ? (rawCampaignStatus as CampaignStatus)
      : undefined;

    const db = this.firebaseService.firestore;

    // 1. Ensure the default tenant exists. Creation goes through the same
    //    service `POST /super/tenants` uses, so the seed and the API leave
    //    Firestore in the same shape: a campaign carrying the 12-day
    //    template in `config.dias`, with no hand-written `days` subcollection
    //    (the days endpoints fall back to `config.dias` when it is empty).
    const tenantSnap = await db.collection('tenants').doc(tenantId).get();
    if (!tenantSnap.exists) {
      const tenantDto = await this.validateDto(
        { name: tenantName, status: 'active' },
        CreateTenantDto,
      );
      await this.tenantsService.createTenant(tenantDto, {
        id: tenantId,
        campaignSlug,
        ...(campaignStatus ? { campaignStatus } : {}),
      });
    }

    // 2. Ensure superadmin exists in Firebase Auth + custom claims + users/{uid}
    const superadmin = await this.adminProvisioning.ensureAdmin(
      (await this.validateDto(
        { email, name, role: 'superadmin', tenantId, password },
        CreateSuperAdminDto,
      )) as ProvisionAdminInput,
    );

    // 3. Ensure the seeded admin exists, so a real admin login can be tested.
    const admin = await this.adminProvisioning.ensureAdmin(
      (await this.validateDto(
        {
          email: adminEmail,
          name: adminName,
          role: 'admin',
          tenantId,
          password: adminPassword,
        },
        CreateSuperAdminDto,
      )) as ProvisionAdminInput,
    );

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
