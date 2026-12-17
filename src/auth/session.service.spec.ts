import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { SessionUser } from '../common/types/auth.types.js';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { SessionService } from './session.service.js';

function createHarness(
  ttlSeconds = '3600',
  cleanupIntervalSeconds = '900',
  whereError?: Error,
) {
  const docs = new Map<string, Record<string, unknown>>();
  const makeRef = (id: string) => ({
    id,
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
  });

  const where = vi.fn((field: string, op: string, cutoff: unknown) => ({
    limit: vi.fn((max: number) => ({
      get: vi.fn(async () => {
        if (whereError) throw whereError;
        const matchedDocs: Array<{
          id: string;
          ref: ReturnType<typeof makeRef>;
        }> = [];
        for (const [id, data] of docs.entries()) {
          if (field !== 'expiresAt' || op !== '<=') continue;
          const val = data['expiresAt'];
          let isMatch = false;
          if (cutoff instanceof Date) {
            if (val instanceof Date) {
              isMatch = val.getTime() <= cutoff.getTime();
            } else if (
              val &&
              typeof (val as { toMillis?: unknown }).toMillis === 'function'
            ) {
              isMatch =
                (val as { toMillis: () => number }).toMillis() <=
                cutoff.getTime();
            }
          } else if (typeof cutoff === 'number' && typeof val === 'number') {
            isMatch = val <= cutoff;
          }
          if (isMatch) {
            matchedDocs.push({ id, ref: makeRef(id) });
          }
          if (matchedDocs.length >= max) break;
        }
        return { docs: matchedDocs };
      }),
    })),
  }));

  const collection = {
    doc: vi.fn((id: string) => makeRef(id)),
    where,
  };

  const batchCommit = vi.fn(async () => {});
  const batchDelete = vi.fn((ref: { id: string }) => {
    docs.delete(ref.id);
  });

  const firebaseService = {
    firestore: {
      collection: vi.fn(() => collection),
      batch: vi.fn(() => ({
        delete: batchDelete,
        commit: batchCommit,
      })),
    },
  } as unknown as FirebaseService;

  const configService = {
    get: vi.fn((key: string) => {
      if (key === 'SESSION_TTL_SECONDS') return ttlSeconds;
      if (key === 'SESSION_CLEANUP_INTERVAL_SECONDS') {
        return cleanupIntervalSeconds;
      }
      return undefined;
    }),
  } as unknown as ConfigService;

  const service = new SessionService(firebaseService, configService);
  return { service, docs, where, batchCommit };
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

  it('cleanupExpiredSessions deletes expired Date and legacy number sessions in batch while keeping active ones', async () => {
    const { service, docs, batchCommit } = createHarness('3600', '0');
    const now = Date.now();
    docs.set('exp-date', {
      uid: 'u1',
      role: 'usuario',
      expiresAt: new Date(now - 5000),
    });
    docs.set('exp-legacy', {
      uid: 'u2',
      role: 'usuario',
      expiresAt: now - 1000,
    });
    docs.set('active-date', {
      uid: 'u3',
      role: 'admin',
      expiresAt: new Date(now + 600_000),
    });

    const deleted = await service.cleanupExpiredSessions(100, now);

    expect(deleted).toBe(2);
    expect(batchCommit).toHaveBeenCalledTimes(1);
    expect(docs.has('exp-date')).toBe(false);
    expect(docs.has('exp-legacy')).toBe(false);
    expect(docs.has('active-date')).toBe(true);
  });

  it('createSession runs opportunistic cleanup, throttles consecutive logins, and survives cleanup errors', async () => {
    const { service, docs, where } = createHarness('3600', '900');
    docs.set('stale-1', {
      uid: 'u0',
      role: 'usuario',
      expiresAt: new Date(Date.now() - 1000),
    });

    const user: SessionUser = {
      id: 'user-1',
      role: 'usuario',
      tenantId: 't_adviento',
      active: true,
    };

    await service.createSession(user);
    expect(docs.has('stale-1')).toBe(false);
    expect(where).toHaveBeenCalledTimes(2); // Date + legacy queries

    // Second login within 900s interval must skip cleanup queries.
    docs.set('stale-2', {
      uid: 'u0',
      role: 'usuario',
      expiresAt: new Date(Date.now() - 1000),
    });
    await service.createSession(user);
    expect(where).toHaveBeenCalledTimes(2);
    expect(docs.has('stale-2')).toBe(true);

    // Cleanup failure must never abort login.
    const failing = createHarness(
      '3600',
      '900',
      new Error('firestore query failed'),
    );
    const token = await failing.service.createSession(user);
    expect(token).toHaveLength(64);
  });

  it('disables opportunistic cleanup on createSession when SESSION_CLEANUP_INTERVAL_SECONDS=0', async () => {
    const { service, docs, where } = createHarness('3600', '0');
    docs.set('stale-1', {
      uid: 'u0',
      role: 'usuario',
      expiresAt: new Date(Date.now() - 1000),
    });

    await service.createSession({
      id: 'user-1',
      role: 'usuario',
      tenantId: 't_adviento',
      active: true,
    });

    expect(where).not.toHaveBeenCalled();
    expect(docs.has('stale-1')).toBe(true);
  });
});
