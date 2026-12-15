import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { FirebaseService } from '../firebase/firebase.service.js';
import type { AdminProvisioningService } from '../auth/admin-provisioning.service.js';
import { SeedService } from './seed.service.js';

const ADMIN_EMAIL = 'alejandroleonpedro7@gmail.com';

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

  return {
    service: new SeedService(firebaseService, configService, provisioning),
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
    userDoc: { ...input, active: true },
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

  return {
    service: new SeedService(firebaseService, configService, provisioning),
    ensureAdmin,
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
});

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
