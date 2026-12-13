import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { SeedService } from './seed.service.js';

/**
 * The Firestore mock throws a sentinel on first touch so a test can tell
 * "validation passed and the seed flow started" from "validation rejected".
 */
function createSeed(password?: string) {
  const collection = vi.fn(() => {
    throw new Error('firestore-touched');
  });

  const firebaseService = {
    firestore: { collection },
  } as unknown as FirebaseService;

  const configService = {
    get: vi.fn((key: string) =>
      key === 'SEED_SUPERADMIN_PASSWORD' ? password : undefined,
    ),
  } as unknown as ConfigService;

  return { service: new SeedService(firebaseService, configService), collection };
}

describe('SeedService.runSeed password gate', () => {
  it('refuses to seed without an explicit SEED_SUPERADMIN_PASSWORD', async () => {
    const { service, collection } = createSeed();

    await expect(service.runSeed()).rejects.toThrow(/SEED_SUPERADMIN_PASSWORD/);
    // Nothing was written before the gate.
    expect(collection).not.toHaveBeenCalled();
  });

  it('starts the seed flow when a password is configured', async () => {
    const { service, collection } = createSeed('Clave-seed-1!');

    await expect(service.runSeed()).rejects.toThrow('firestore-touched');
    expect(collection).toHaveBeenCalledWith('tenants');
  });
});
