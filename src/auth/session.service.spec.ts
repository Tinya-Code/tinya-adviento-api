import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { SessionUser } from '../common/types/auth.types.js';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { SessionService } from './session.service.js';

function createHarness(ttlSeconds = '3600') {
  const docs = new Map<string, Record<string, unknown>>();
  const collection = {
    doc: vi.fn((id: string) => ({
      set: vi.fn(async (data: Record<string, unknown>) => {
        docs.set(id, data);
      }),
      get: vi.fn(async () => {
        const data = docs.get(id);
        return {
          exists: data !== undefined,
          data: () => data,
        };
      }),
      delete: vi.fn(async () => {
        docs.delete(id);
      }),
    })),
  };

  const firebaseService = {
    firestore: {
      collection: vi.fn(() => collection),
    },
  } as unknown as FirebaseService;

  const configService = {
    get: vi.fn(() => ttlSeconds),
  } as unknown as ConfigService;

  const service = new SessionService(firebaseService, configService);
  return { service, docs };
}

describe('SessionService', () => {
  it('stores expiresAt as a Date instance for Firestore TTL on createSession', async () => {
    const { service, docs } = createHarness('3600');
    const user: SessionUser = {
      id: 'user-1',
      role: 'usuario',
      tenantId: 't_adviento',
      active: true,
    };

    const before = Date.now();
    const token = await service.createSession(user);
    const stored = docs.get(token);

    expect(token).toHaveLength(64);
    expect(stored?.uid).toBe('user-1');
    expect(stored?.tenantId).toBe('t_adviento');
    expect(stored?.expiresAt).toBeInstanceOf(Date);
    expect((stored?.expiresAt as Date).getTime()).toBeGreaterThanOrEqual(
      before + 3599 * 1000,
    );
  });

  it.each([
    ['Date', (ms: number) => new Date(ms)],
    ['Firestore Timestamp', (ms: number) => ({ toMillis: () => ms })],
    ['legacy number', (ms: number) => ms],
  ])(
    'validates active sessions with %s expiresAt without renewing above threshold',
    async (_label, makeExpiresAt) => {
      const { service, docs } = createHarness('3600');
      docs.set('tok-ok', {
        uid: 'user-1',
        role: 'usuario',
        tenantId: 't_adviento',
        expiresAt: makeExpiresAt(Date.now() + 30 * 60 * 1000),
      });

      const result = await service.validateAndMaybeRenew('tok-ok');

      expect(result).not.toBeNull();
      expect(result?.renewedToken).toBeUndefined();
      expect(docs.has('tok-ok')).toBe(true);
    },
  );

  it.each([
    ['Date', (ms: number) => new Date(ms)],
    ['Firestore Timestamp', (ms: number) => ({ toMillis: () => ms })],
    ['legacy number', (ms: number) => ms],
  ])(
    'deletes expired sessions and returns null for %s expiresAt',
    async (_label, makeExpiresAt) => {
      const { service, docs } = createHarness('3600');
      docs.set('tok-exp', {
        uid: 'user-1',
        role: 'usuario',
        expiresAt: makeExpiresAt(Date.now() - 1000),
      });

      const result = await service.validateAndMaybeRenew('tok-exp');

      expect(result).toBeNull();
      expect(docs.has('tok-exp')).toBe(false);
    },
  );

  it('renews sessions within threshold with a new Date expiresAt and removes old token', async () => {
    const { service, docs } = createHarness('3600');
    docs.set('tok-soon', {
      uid: 'admin-1',
      role: 'admin',
      tenantId: 't_adviento',
      expiresAt: { toMillis: () => Date.now() + 5 * 60 * 1000 },
    });

    const result = await service.validateAndMaybeRenew('tok-soon');

    expect(result?.renewedToken).toBeDefined();
    expect(result?.session.expiresAt).toBeInstanceOf(Date);
    expect((result?.session.expiresAt as Date).getTime()).toBeGreaterThan(
      Date.now() + 50 * 60 * 1000,
    );
    expect(docs.has('tok-soon')).toBe(false);
    expect(docs.has(result!.renewedToken!)).toBe(true);
  });
});
