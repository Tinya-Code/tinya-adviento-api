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
    status: 'active',
  };
}

function createMockFirebase(
  docData: Record<string, unknown> | Array<Record<string, unknown>> | undefined,
  campaignsBySlug: Record<string, { slug: string; tenantId?: string }> = {},
) {
  const whereCalls: Array<{ field: string; op: string; value: unknown }> = [];
  const setCalls: Array<{ uid: string; data: Record<string, unknown> }> = [];
  const docsList = Array.isArray(docData) ? docData : docData ? [docData] : [];

  const docRef = {
    id: USER_ID,
    get: async () => ({
      exists: docsList.length > 0,
      data: () => docsList[0],
    }),
    set: vi.fn(async (data: Record<string, unknown>) => {
      setCalls.push({ uid: USER_ID, data });
    }),
  };

  function makeQuery(collectionName: string) {
    const localWhere: Array<{ field: string; op: string; value: unknown }> = [];
    const q: any = {
      where: vi.fn((field: string, op: string, value: unknown) => {
        const entry = { field, op, value };
        whereCalls.push(entry);
        localWhere.push(entry);
        return q;
      }),
      limit: vi.fn(() => q),
      doc: vi.fn((key?: string) => {
        if (collectionName === 'campaigns' && key) {
          const hit = campaignsBySlug[key];
          return {
            get: async () => ({ exists: Boolean(hit), data: () => hit }),
          };
        }
        return docRef;
      }),
      get: async () => {
        if (collectionName === 'campaigns') {
          const entries = Object.values(campaignsBySlug);
          const slugConstraint = localWhere.find((c) => c.field === 'slug');
          const hit = slugConstraint
            ? entries.find((c) => c.slug === slugConstraint.value)
            : undefined;
          return {
            empty: !hit,
            docs: hit ? [{ id: hit.slug, data: () => hit }] : [],
          };
        }
        let matched = [...docsList];
        for (const { field, op, value } of localWhere) {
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
          docs: matched.map((d) => ({ id: (d['id'] as string) ?? USER_ID, data: () => d })),
        };
      },
    };
    return q;
  }

  const firestore = {
    collection: vi.fn((name: string) => makeQuery(name)),
  };

  return {
    firebaseService: { firestore } as unknown as FirebaseService,
    docRef,
    whereCalls,
    setCalls,
  };
}

function createService(
  docData: Record<string, unknown> | Array<Record<string, unknown>> | undefined,
  campaignsBySlug?: Record<string, { slug: string; tenantId?: string }>,
) {
  const { firebaseService, docRef, whereCalls, setCalls } = createMockFirebase(
    docData,
    campaignsBySlug,
  );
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
  return { service, docRef, whereCalls, setCalls };
}

describe('AuthService.loginByPhone', () => {
  it('creates a session when user exists by phone', async () => {
    const { service } = createService({
      ...baseDoc(PHONE),
      tenantId: 't1',
    });

    const result = await service.loginByPhone(PHONE, { tenantId: 't1' });

    expect(result).toMatchObject({ token: 'session-token-123' });
    expect(result.user).toMatchObject({ id: USER_ID, role: 'usuario' });
  });

  it('throws when user is not found by phone', async () => {
    const { service } = createService(undefined);

    await expect(
      service.loginByPhone(PHONE, { tenantId: 't1' }),
    ).rejects.toThrow();
  });

  it('queries both `digits` and `+digits` forms for compat with legacy docs', async () => {
    const { service, whereCalls } = createService({
      ...baseDoc('+924932128'),
      tenantId: 't1',
    });

    await service.loginByPhone('924932128', { tenantId: 't1' });

    expect(whereCalls).toContainEqual({
      field: 'phone',
      op: 'in',
      value: ['924932128', '+924932128'],
    });
  });

  it('finds a legacy doc stored as `+924932128` when the caller dials `924932128`', async () => {
    const { service } = createService({
      ...baseDoc('+924932128'),
      tenantId: 't1',
    });

    const result = await service.loginByPhone('924932128', { tenantId: 't1' });

    expect(result).toMatchObject({ token: 'session-token-123' });
    expect(result.user).toMatchObject({ id: USER_ID, role: 'usuario' });
  });

  it('finds a digits-only doc', async () => {
    const { service } = createService({
      ...baseDoc('924932128'),
      tenantId: 't1',
    });

    const result = await service.loginByPhone('924932128', { tenantId: 't1' });

    expect(result).toMatchObject({ token: 'session-token-123' });
    expect(result.user).toMatchObject({ id: USER_ID, role: 'usuario' });
  });

  it('scopes phone lookup to the tenant of campaignSlug when provided', async () => {
    const { service, whereCalls } = createService(
      [
        { ...baseDoc('924932128'), id: 'u_other', tenantId: 't_other' },
        { ...baseDoc('924932128'), id: 'u_mia', tenantId: 't_mia' },
      ],
      { 'mia-beauty': { slug: 'mia-beauty', tenantId: 't_mia' } },
    );

    const result = await service.loginByPhone('924932128', { campaignSlug: 'mia-beauty' });

    expect(whereCalls).toContainEqual({ field: 'tenantId', op: '==', value: 't_mia' });
    expect(result.user.id).toBe('u_mia');
  });

  it('rejects unknown campaignSlug with 404', async () => {
    const { service } = createService(baseDoc('924932128'), {});

    await expect(
      service.loginByPhone('924932128', { campaignSlug: 'missing' }),
    ).rejects.toMatchObject({ status: 404 });
  });

  // adviento-config-cleanup S7: sin scope el lookup con `limit(1)` sería
  // global y podría devolver el primer match de CUALQUIER negocio.
  it('rejects a login without tenant scope with 400', async () => {
    const { service } = createService({
      ...baseDoc(PHONE),
      tenantId: 't1',
    });

    await expect(service.loginByPhone(PHONE)).rejects.toMatchObject({
      status: 400,
    });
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
        : name === 'campaigns'
          ? campaignsReturning([])(name)
          : {};
  }

  /**
   * multi-tenant-links S8: campaigns resolve by `tenantId` (one campaign
   * per tenant, same shape as `resolveTenantCampaign`).
   */
  function campaignsReturning(slugs: string[]) {
    return (name: string) =>
      name === 'campaigns'
        ? {
            where: vi.fn(() => ({
              limit: vi.fn(() => ({
                get: async () => ({
                  docs: slugs.map((slug) => ({ data: () => ({ slug }) })),
                }),
              })),
            })),
          }
        : {};
  }

  function enrichService(
    tenants: Record<string, unknown> | undefined,
    slugs: string[],
  ) {
    return createEnrichService((name) => {
      const tenantsPart = tenantsReturning(tenants)(name);
      if (name === 'campaigns') return campaignsReturning(slugs)(name);
      return tenantsPart;
    });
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

  // multi-tenant-links S8: the session carries the business slug so the
  // client can redirect without reading the environment.
  it('attaches campaignSlug resolved from the tenant campaign', async () => {
    const { service } = enrichService({ name: 'Café Sol' }, ['aviento']);

    const out = await service.enrichSessionUser(ADMIN);

    expect(out.campaignSlug).toBe('aviento');
    expect(out.tenantName).toBe('Café Sol');
  });

  it('omits campaignSlug when the tenant has no campaign', async () => {
    const { service } = enrichService({ name: 'Café Sol' }, []);

    const out = await service.enrichSessionUser(ADMIN);

    expect(out.tenantName).toBe('Café Sol');
    expect(out.campaignSlug).toBeUndefined();
  });

  it('does not resolve a slug for a client session', async () => {
    const { service } = enrichService({ name: 'Café Sol' }, ['aviento']);

    const out = await service.enrichSessionUser({
      ...ADMIN,
      id: 'u1',
      role: 'usuario',
    });

    expect(out.campaignSlug).toBeUndefined();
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

  it('rejects duplicate phone within the same tenant with 409', async () => {
    const { service, setCalls } = createService([
      { ...baseDoc('5491111111111'), tenantId: 'tenant-1' },
    ]);

    await expect(
      service.register('Duplicado', '+54 9 11 1111-1111', 'tenant-1'),
    ).rejects.toMatchObject({ status: 409 });
    expect(setCalls).toHaveLength(0);
  });

  it('allows the same phone in a different tenant', async () => {
    const { service, setCalls } = createService([
      { ...baseDoc('5491111111111'), tenantId: 'tenant-1' },
    ]);

    await service.register('Cliente B', '5491111111111', 'tenant-2');

    expect(setCalls).toHaveLength(1);
    expect(setCalls[0].data.tenantId).toBe('tenant-2');
  });
});
