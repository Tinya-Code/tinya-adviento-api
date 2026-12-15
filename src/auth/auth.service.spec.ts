import { describe, expect, it, vi } from 'vitest';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { AuthService } from './auth.service.js';

const PHONE = '+5491123456789';
const USER_ID = 'u_cliente';

function baseDoc(phone: string) {
  return {
    id: USER_ID,
    name: 'Cliente Test',
    phone,
    role: 'usuario' as const,
    active: true,
  };
}

function createMockFirebase(docData: Record<string, unknown> | undefined) {
  const whereCalls: Array<{ field: string; op: string; value: unknown }> = [];
  const setCalls: Array<{ uid: string; data: Record<string, unknown> }> = [];

  const docRef = {
    id: USER_ID,
    get: async () => docSnapshot,
    set: vi.fn(async (data: Record<string, unknown>) => {
      setCalls.push({ uid: USER_ID, data });
    }),
  };

  const docSnapshot = {
    exists: Boolean(docData),
    empty: !docData,
    data: () => docData,
    docs: docData ? [{ id: USER_ID, data: () => docData }] : [],
  };

  const query = {
    where: vi.fn((field: string, op: string, value: unknown) => {
      whereCalls.push({ field, op, value });
      return query;
    }),
    limit: vi.fn(() => query),
    doc: vi.fn(() => docRef),
    get: async () => {
      if (!docData) {
        return { ...docSnapshot, empty: true, docs: [] };
      }
      const constraint = whereCalls[whereCalls.length - 1];
      let matched: Record<string, unknown>[] = [docData];
      if (constraint) {
        const { field, op, value } = constraint;
        if (op === 'in') {
          const vals = Array.isArray(value) ? value : [value];
          matched = matched.filter((d) => vals.includes(d[field]));
        } else if (op === '==') {
          matched = matched.filter((d) => d[field] === value);
        }
      }
      return {
        exists: matched.length > 0,
        empty: matched.length === 0,
        data: () => matched[0],
        docs: matched.map((d) => ({ id: USER_ID, data: () => d })),
      };
    },
  };

  const firestore = {
    collection: vi.fn(() => query),
  };

  return {
    firebaseService: { firestore } as unknown as FirebaseService,
    query,
    docRef,
    whereCalls,
    setCalls,
  };
}

function createService(docData: Record<string, unknown> | undefined) {
  const { firebaseService, query, docRef, whereCalls, setCalls } = createMockFirebase(docData);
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
  return { service, query, docRef, whereCalls, setCalls };
}

describe('AuthService.loginByPhone', () => {
  it('creates a session when user exists by phone', async () => {
    const { service } = createService(baseDoc(PHONE));

    const result = await service.loginByPhone(PHONE);

    expect(result).toMatchObject({ token: 'session-token-123' });
    expect(result.user).toMatchObject({ id: USER_ID, role: 'usuario' });
  });

  it('throws when user is not found by phone', async () => {
    const { service } = createService(undefined);

    await expect(service.loginByPhone(PHONE)).rejects.toThrow();
  });

  it('queries both `digits` and `+digits` forms for compat with legacy docs', async () => {
    const { service, whereCalls } = createService(baseDoc('+924932128'));

    await service.loginByPhone('924932128');

    expect(whereCalls).toContainEqual({
      field: 'phone',
      op: 'in',
      value: ['924932128', '+924932128'],
    });
  });

  it('finds a legacy doc stored as `+924932128` when the caller dials `924932128`', async () => {
    const { service } = createService(baseDoc('+924932128'));

    const result = await service.loginByPhone('924932128');

    expect(result).toMatchObject({ token: 'session-token-123' });
    expect(result.user).toMatchObject({ id: USER_ID, role: 'usuario' });
  });

  it('finds a digits-only doc', async () => {
    const { service } = createService(baseDoc('924932128'));

    const result = await service.loginByPhone('924932128');

    expect(result).toMatchObject({ token: 'session-token-123' });
    expect(result.user).toMatchObject({ id: USER_ID, role: 'usuario' });
  });
});

describe('AuthService.enrichSessionUser (S8)', () => {
  const ADMIN = {
    id: 'a1',
    email: 'a@x.com',
    name: 'Admin',
    role: 'admin' as const,
    tenantId: 't1',
  };

  function createEnrichService(collectionImpl: (name: string) => unknown) {
    const collection = vi.fn(collectionImpl);
    const service = new AuthService(
      { firestore: { collection } } as any,
      {} as any,
      {} as any,
      { get: vi.fn(() => undefined) } as any,
    );
    return { service, collection };
  }

  function tenantsReturning(data: Record<string, unknown> | undefined) {
    return (name: string) =>
      name === 'tenants'
        ? { doc: vi.fn(() => ({ get: async () => ({ exists: Boolean(data), data: () => data }) })) }
        : {};
  }

  it('attaches the business name for an admin session', async () => {
    const { service } = createEnrichService(tenantsReturning({ name: 'Café Sol' }));

    const out = await service.enrichSessionUser(ADMIN);

    expect(out.tenantName).toBe('Café Sol');
  });

  it('does not read tenants for a client session', async () => {
    const { service, collection } = createEnrichService(tenantsReturning({ name: 'Café Sol' }));

    const out = await service.enrichSessionUser({
      ...ADMIN,
      id: 'u1',
      role: 'usuario',
    });

    expect(out.tenantName).toBeUndefined();
    expect(collection).not.toHaveBeenCalled();
  });

  it('does not read tenants for a superadmin without tenant', async () => {
    const { service, collection } = createEnrichService(tenantsReturning({ name: 'Café Sol' }));

    const out = await service.enrichSessionUser({
      ...ADMIN,
      id: 's1',
      role: 'superadmin',
      tenantId: undefined,
    });

    expect(out.tenantName).toBeUndefined();
    expect(collection).not.toHaveBeenCalled();
  });

  it('leaves the user unchanged when the tenant document is missing', async () => {
    const { service } = createEnrichService(tenantsReturning(undefined));

    const out = await service.enrichSessionUser(ADMIN);

    expect(out).toEqual(ADMIN);
    expect(out.tenantName).toBeUndefined();
  });
});

describe('AuthService.register', () => {
  it('stores the phone as digits only', async () => {
    const { service, setCalls } = createService(undefined);

    await service.register('Cliente Test', '+54 9 11 2345-6789');

    expect(setCalls).toHaveLength(1);
    expect(setCalls[0].data.phone).toBe('5491123456789');
  });

  it('writes the registering tenant into the user doc (S1)', async () => {
    const { service, setCalls } = createService(undefined);

    await service.register('Cliente Test', '+5491111111111', 'tenant-1');

    expect(setCalls[0].data.tenantId).toBe('tenant-1');
  });

  it('omits tenantId when the caller has no tenant scope', async () => {
    const { service, setCalls } = createService(undefined);

    await service.register('Cliente Test', '+5491111111111');

    expect(setCalls[0].data).not.toHaveProperty('tenantId');
  });
});
