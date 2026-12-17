import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { FirebaseService } from '../firebase/firebase.service.js';
import type { AdminProvisioningService } from '../auth/admin-provisioning.service.js';
import type { SuperTenantsService } from '../super/super-tenants.service.js';
import { globalValidationPipe } from '../common/validation/global-validation.pipe.js';
import { CreateSuperAdminDto } from '../super/dto/super-admin.dto.js';
import { CreateTenantDto } from '../super/dto/tenant.dto.js';
import { DEFAULT_SEED_ADMIN_EMAIL, SeedService } from './seed.service.js';

const ADMIN_EMAIL = DEFAULT_SEED_ADMIN_EMAIL;

/**
 * The Firestore mock throws a sentinel on first touch so a test can tell
 * "validation passed and the seed flow started" from "validation rejected".
 */
function createSeed(superadminPassword?: string, adminPassword?: string) {
  const collection = vi.fn(() => {
    throw new Error('firestore-touched');
  });

  const firebaseService = {
    firestore: { collection },
  } as unknown as FirebaseService;

  const configService = {
    get: vi.fn((key: string) => {
      if (key === 'SEED_SUPERADMIN_PASSWORD') return superadminPassword;
      if (key === 'SEED_ADMIN_PASSWORD') return adminPassword;
      return undefined;
    }),
  } as unknown as ConfigService;

  const provisioning = {
    ensureAdmin: vi.fn(),
  } as unknown as AdminProvisioningService;

  const tenantsService = {
    createTenant: vi.fn(),
  } as unknown as SuperTenantsService;

  return {
    service: new SeedService(
      firebaseService,
      configService,
      provisioning,
      tenantsService,
    ),
    collection,
    provisioning,
  };
}

/** Seed whose tenant and campaign already exist, so the flow reaches provisioning. */
function createSeedWithExistingTenant(
  superadminPassword: string,
  adminPassword: string,
  adminEmail?: string,
) {
  const ensureAdmin = vi.fn(async (input: { role: string; email: string }) => ({
    uid: `uid-${input.role}`,
    createdAuthUser: true,
    documentWritten: true,
    userDoc: { ...input, status: 'active' },
  }));

  const collections = {
    tenants: {
      doc: () => ({ get: async () => ({ exists: true }), set: vi.fn() }),
    },
    campaigns: {
      doc: () => ({
        get: async () => ({ exists: true }),
        collection: () => ({ doc: () => ({ set: vi.fn() }) }),
      }),
    },
  };

  const firebaseService = {
    firestore: {
      collection: vi.fn(
        (name: string) => collections[name as keyof typeof collections],
      ),
    },
  } as unknown as FirebaseService;

  const configService = {
    get: vi.fn((key: string) => {
      if (key === 'SEED_SUPERADMIN_PASSWORD') return superadminPassword;
      if (key === 'SEED_ADMIN_PASSWORD') return adminPassword;
      if (key === 'SEED_ADMIN_EMAIL') return adminEmail;
      return undefined;
    }),
  } as unknown as ConfigService;

  const provisioning = { ensureAdmin } as unknown as AdminProvisioningService;
  const createTenant = vi.fn();
  const tenantsService = { createTenant } as unknown as SuperTenantsService;

  return {
    service: new SeedService(
      firebaseService,
      configService,
      provisioning,
      tenantsService,
    ),
    ensureAdmin,
    createTenant,
  };
}

describe('SeedService.runSeed password gates', () => {
  it('refuses to seed without an explicit SEED_SUPERADMIN_PASSWORD', async () => {
    const { service, collection } = createSeed();

    await expect(service.runSeed()).rejects.toThrow(/SEED_SUPERADMIN_PASSWORD/);
    // Nothing was written before the gate.
    expect(collection).not.toHaveBeenCalled();
  });

  it('refuses to seed without an explicit SEED_ADMIN_PASSWORD', async () => {
    const { service, collection } = createSeed('Clave-seed-1!');

    await expect(service.runSeed()).rejects.toThrow(/SEED_ADMIN_PASSWORD/);
    expect(collection).not.toHaveBeenCalled();
  });

  it('starts the seed flow when both passwords are configured', async () => {
    const { service, collection } = createSeed(
      'Clave-seed-1!',
      'Clave-seed-2!',
    );

    await expect(service.runSeed()).rejects.toThrow('firestore-touched');
    expect(collection).toHaveBeenCalledWith('tenants');
  });

  it('rejects passwords shorter than 6 characters before touching Firestore', async () => {
    const { service, collection } = createSeed('Clave-seed-1!', '1234');

    await expect(service.runSeed()).rejects.toThrow(
      /SEED_ADMIN_PASSWORD must be at least 6 characters/,
    );
    expect(collection).not.toHaveBeenCalled();
  });

  it('rejects invalid SEED_CAMPAIGN_STATUS before touching Firestore', async () => {
    const { service, collection } = createSeedWithEnv({
      SEED_SUPERADMIN_PASSWORD: 'Clave-seed-1!',
      SEED_ADMIN_PASSWORD: 'Clave-seed-2!',
      SEED_CAMPAIGN_STATUS: 'bogus',
    });

    await expect(service.runSeed()).rejects.toThrow(/SEED_CAMPAIGN_STATUS/);
    expect(collection).not.toHaveBeenCalled();
  });
});

function createSeedWithEnv(env: Record<string, string | undefined>) {
  const collection = vi.fn(() => {
    throw new Error('firestore-touched');
  });
  const firebaseService = {
    firestore: { collection },
  } as unknown as FirebaseService;
  const configService = {
    get: vi.fn((key: string) => env[key]),
  } as unknown as ConfigService;
  return {
    service: new SeedService(
      firebaseService,
      configService,
      { ensureAdmin: vi.fn() } as unknown as AdminProvisioningService,
      { createTenant: vi.fn() } as unknown as SuperTenantsService,
    ),
    collection,
  };
}

describe('SeedService.runSeed admin provisioning', () => {
  it('provisions the superadmin and the seeded admin through the shared service', async () => {
    const { service, ensureAdmin } = createSeedWithExistingTenant(
      'Clave-seed-1!',
      'Clave-seed-2!',
    );

    const result = await service.runSeed();

    expect(ensureAdmin).toHaveBeenCalledTimes(2);
    expect(ensureAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'superadmin',
        email: 'superadmin@adviento.local',
        tenantId: 't_aviento',
      }),
    );
    expect(ensureAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'admin',
        email: ADMIN_EMAIL,
        tenantId: 't_aviento',
        password: 'Clave-seed-2!',
      }),
    );

    expect(result.adminEmail).toBe(ADMIN_EMAIL);
    expect(result.adminUid).toBe('uid-admin');
    expect(result.superadminUid).toBe('uid-superadmin');
  });

  it('honours SEED_ADMIN_EMAIL when it is set', async () => {
    const { service, ensureAdmin } = createSeedWithExistingTenant(
      'Clave-seed-1!',
      'Clave-seed-2!',
      'otro@cafe.test',
    );

    await service.runSeed();

    expect(ensureAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'admin', email: 'otro@cafe.test' }),
    );
  });
});

/**
 * Fresh database: no tenant yet. Whatever the seed creates has to come from
 * the same service `POST /super/tenants` uses, so both paths leave Firestore
 * in the same shape (a `draft` campaign, no hand-written `days` subcollection).
 */
function createSeedWithMissingTenant(extraEnv: Record<string, string> = {}) {
  const ensureAdmin = vi.fn(async (input: { role: string; email: string }) => ({
    uid: `uid-${input.role}`,
    createdAuthUser: true,
    documentWritten: true,
    userDoc: { ...input, status: 'active' },
  }));

  const createTenant = vi.fn(
    async (
      dto: { name: string; status?: string },
      options?: { id?: string; campaignSlug?: string },
    ) => ({
      id: options?.id ?? 't_generated',
      name: dto.name,
      status: dto.status ?? 'active',
      createdAt: '2026-12-15T00:00:00.000Z',
    }),
  );

  const collection = vi.fn((name: string) =>
    name === 'tenants'
      ? { doc: () => ({ get: async () => ({ exists: false }) }) }
      : { doc: () => ({ set: vi.fn() }) },
  );

  const firebaseService = {
    firestore: { collection },
  } as unknown as FirebaseService;

  const configService = {
    get: vi.fn((key: string) => {
      if (key === 'SEED_SUPERADMIN_PASSWORD') return 'Clave-seed-1!';
      if (key === 'SEED_ADMIN_PASSWORD') return 'Clave-seed-2!';
      return extraEnv[key];
    }),
  } as unknown as ConfigService;

  const tenantsService = { createTenant } as unknown as SuperTenantsService;
  const provisioning = { ensureAdmin } as unknown as AdminProvisioningService;

  return {
    service: new SeedService(
      firebaseService,
      configService,
      provisioning,
      tenantsService,
    ),
    createTenant,
    collection,
  };
}

describe('SeedService.runSeed tenant creation', () => {
  it('creates the missing tenant through SuperTenantsService, not by writing Firestore directly', async () => {
    const { service, createTenant, collection } = createSeedWithMissingTenant();

    const result = await service.runSeed();

    expect(createTenant).toHaveBeenCalledTimes(1);
    expect(createTenant).toHaveBeenCalledWith(
      { name: 'Adviento', status: 'active' },
      { id: 't_aviento', campaignSlug: 'aviento' },
    );
    expect(collection).not.toHaveBeenCalledWith('campaigns');
    expect(result.tenantId).toBe('t_aviento');
    expect(result.campaignSlug).toBe('aviento');
  });

  it('leaves an existing tenant alone', async () => {
    const { service, ensureAdmin, createTenant } = createSeedWithExistingTenant(
      'Clave-seed-1!',
      'Clave-seed-2!',
    );

    await service.runSeed();

    expect(ensureAdmin).toHaveBeenCalledTimes(2);
    expect(createTenant).not.toHaveBeenCalled();
  });

  it('forwards SEED_CAMPAIGN_STATUS=live when creating the missing tenant', async () => {
    const { service, createTenant } = createSeedWithMissingTenant({
      SEED_CAMPAIGN_STATUS: 'live',
    });

    await service.runSeed();

    expect(createTenant).toHaveBeenCalledWith(
      { name: 'Adviento', status: 'active' },
      { id: 't_aviento', campaignSlug: 'aviento', campaignStatus: 'live' },
    );
  });
});

// adviento-config-cleanup S5: el seed valida sus inputs con la MISMA
// instancia globalValidationPipe que aplica main.ts al tráfico HTTP, así
// nunca escribe algo que la capa HTTP rechazaría (y viceversa).
describe('SeedService.runSeed · same DTO validation as the HTTP layer (S5)', () => {
  it('validates the tenant payload through globalValidationPipe before creating', async () => {
    const transform = vi.spyOn(globalValidationPipe, 'transform');
    const { service } = createSeedWithMissingTenant();
    try {
      await service.runSeed();

      expect(transform).toHaveBeenCalledWith(
        { name: 'Adviento', status: 'active' },
        expect.objectContaining({ metatype: CreateTenantDto }),
      );
    } finally {
      transform.mockRestore();
    }
  });

  it('validates every admin provisioning input through globalValidationPipe', async () => {
    const transform = vi.spyOn(globalValidationPipe, 'transform');
    const { service } = createSeedWithExistingTenant(
      'Clave-seed-1!',
      'Clave-seed-2!',
    );
    try {
      await service.runSeed();

      expect(transform).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'superadmin', tenantId: 't_aviento' }),
        expect.objectContaining({ metatype: CreateSuperAdminDto }),
      );
      expect(transform).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'admin' }),
        expect.objectContaining({ metatype: CreateSuperAdminDto }),
      );
    } finally {
      transform.mockRestore();
    }
  });

  it('the shared pipe stays strict: unknown keys fail like they do on HTTP', async () => {
    await expect(
      globalValidationPipe.transform(
        { name: 'Adviento', status: 'active', bogus: 1 },
        { type: 'body', metatype: CreateTenantDto },
      ),
    ).rejects.toThrow();
  });
});
