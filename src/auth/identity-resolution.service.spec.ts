import { describe, expect, it, vi } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { IdentityResolutionService } from './identity-resolution.service.js';

function createService(doc: { exists: boolean; data: () => unknown } | null) {
  const get = vi.fn(async () => doc);
  const docRef = { get };
  const collection = vi.fn(() => ({ doc: () => docRef }));
  const firebaseService = { firestore: { collection } } as unknown as FirebaseService;
  return new IdentityResolutionService(firebaseService);
}

describe('IdentityResolutionService.resolveByUid (S8 status unification)', () => {
  it('blocks a suspended account with the exact deactivation error', async () => {
    const service = createService({
      exists: true,
      data: () => ({ email: 'a@x.test', role: 'usuario', status: 'suspended' }),
    });

    await expect(service.resolveByUid('uid-1')).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      message: 'User account is deactivated',
      code: 'AUTH_INVALID',
    });
  });

  it('treats a missing status as active (legacy docs keep working)', async () => {
    const service = createService({
      exists: true,
      data: () => ({ email: 'a@x.test', role: 'usuario' }),
    });

    const user = await service.resolveByUid('uid-1');

    expect(user).toMatchObject({ id: 'uid-1', email: 'a@x.test', role: 'usuario' });
  });

  it('throws 403 when the account is not provisioned', async () => {
    const service = createService({ exists: false, data: () => ({}) });

    await expect(service.resolveByUid('uid-missing')).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      message: 'User account is not provisioned',
      code: 'AUTH_INVALID',
    });
  });
});
