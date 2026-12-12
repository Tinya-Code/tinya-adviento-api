import { describe, expect, it, vi } from 'vitest';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { AuthService } from './auth.service.js';

const PHONE = '+5491123456789';
const USER_ID = 'u_cliente';

function createMockFirebase(docData: Record<string, unknown> | undefined) {
  const docRef = {
    id: USER_ID,
    get: async () => snapshot,
  };
  const snapshot = {
    exists: Boolean(docData),
    empty: !docData,
    data: () => docData,
    docs: docData ? [{ id: USER_ID, data: () => docData }] : [],
  };

  const query = {
    where: vi.fn(() => query),
    limit: vi.fn(() => query),
    get: async () => snapshot,
  };

  const firestore = {
    collection: vi.fn(() => query),
  };

  return {
    firebaseService: { firestore } as unknown as FirebaseService,
    query,
  };
}

function createService(docData: Record<string, unknown> | undefined) {
  const { firebaseService, query } = createMockFirebase(docData);
  const service = new AuthService(
    firebaseService as FirebaseService,
    {
      resolveByUid: vi.fn(async (uid: string) => ({
        id: uid,
        email: '',
        name: 'Cliente Test',
        role: 'usuario' as const,
      })),
    } as any,
    {
      createSession: vi.fn(async () => 'session-token-123'),
    } as any,
    { get: vi.fn(() => undefined) } as any,
  );
  return { service, query };
}

describe('AuthService.loginByPhone', () => {
  it('creates a session when user exists by phone', async () => {
    const { service } = createService({
      id: USER_ID,
      name: 'Cliente Test',
      phone: PHONE,
      role: 'usuario',
      active: true,
    });

    const result = await service.loginByPhone(PHONE);

    expect(result).toMatchObject({ token: 'session-token-123' });
    expect(result.user).toMatchObject({ id: USER_ID, role: 'usuario' });
  });

  it('throws when user is not found by phone', async () => {
    const { service } = createService(undefined);

    await expect(service.loginByPhone(PHONE)).rejects.toThrow();
  });
});
