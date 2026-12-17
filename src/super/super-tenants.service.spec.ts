import { HttpException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { SuperTenantsService } from './super-tenants.service.js';

/**
 * `plan` was removed from the product (feature admin-product-pass S7):
 * tenants are businesses, not subscription tiers. These tests pin that no
 * plan key is written on create nor returned for legacy documents that still
 * carry one in Firestore.
 */
function createService(legacyData: Record<string, unknown>) {
  const set = vi.fn(async () => undefined);
  const docRef = {
    id: 't_cafe',
    set,
    get: async () => ({ exists: true, data: () => legacyData }),
  };
  const tenantsCollection = {
    doc: vi.fn(() => docRef),
    get: async () => ({ docs: [{ id: 't_cafe', data: () => legacyData }] }),
  };
  const campaignSet = vi.fn(async () => undefined);
  // A tenant without a campaign must not fail the update: the query resolves
  // to an empty snapshot and the sync is skipped silently.
  const campaignGet = vi.fn(async () => ({ empty: true, docs: [] }));
  const campaignsCollection = {
    doc: vi.fn(() => ({ set: campaignSet })),
    where: vi.fn(() => ({ limit: vi.fn(() => ({ get: campaignGet })) })),
  };

  const firestore = {
    collection: vi.fn((name: string) =>
      name === 'tenants' ? tenantsCollection : campaignsCollection,
    ),
  };
  const firebaseService = { firestore } as unknown as FirebaseService;

  return { service: new SuperTenantsService(firebaseService), set };
}

describe('SuperTenantsService listTenants pagination & search (S1)', () => {
  function createService(docs: Array<{ id: string; data: Record<string, unknown> }>) {
    const collection = {
      get: async () => ({ docs: docs.map((d) => ({ id: d.id, data: () => d.data })) }),
    };
    const firestore = { collection: vi.fn(() => collection) };
    const firebaseService = { firestore } as unknown as FirebaseService;
    return new SuperTenantsService(firebaseService);
  }

  const baseDocs = [
    { id: 't_1', data: { name: 'Café Sol', status: 'active', createdAt: '2026-01-01T00:00:00.000Z' } },
    { id: 't_2', data: { name: 'Panadería María', status: 'active', createdAt: '2026-01-02T00:00:00.000Z' } },
    { id: 't_3', data: { name: 'Café del Centro', status: 'suspended', createdAt: '2026-01-03T00:00:00.000Z' } },
    { id: 't_4', data: { name: 'Librería ABC', status: 'active', createdAt: '2026-01-04T00:00:00.000Z' } },
  ];

  it('returns all tenants without params', async () => {
    const service = createService(baseDocs);
    const page = await service.listTenants();
    expect(page.data).toHaveLength(4);
    expect(page.meta.nextCursor).toBeNull();
    expect(page.meta.total).toBe(4);
  });

  it('limits results to `limit` and sets nextCursor', async () => {
    const service = createService(baseDocs);
    const page = await service.listTenants({ limit: 2 });
    expect(page.data).toHaveLength(2);
    expect(page.data.map((i) => i.id)).toEqual(['t_1', 't_2']);
    expect(page.meta.nextCursor).toBe('t_2');
    expect(page.meta.total).toBe(4);
  });

  it('continues after `cursor`', async () => {
    const service = createService(baseDocs);
    const page = await service.listTenants({ limit: 2, cursor: 't_2' });
    expect(page.data).toHaveLength(2);
    expect(page.data.map((i) => i.id)).toEqual(['t_3', 't_4']);
    expect(page.meta.nextCursor).toBeNull();
  });

  it('filters by search (case-insensitive, contains)', async () => {
    const service = createService(baseDocs);
    const page = await service.listTenants({ search: 'café' });
    expect(page.data.map((i) => i.id)).toEqual(['t_1', 't_3']);
    expect(page.meta.total).toBe(2);
  });

  it('combines search + limit + cursor', async () => {
    const service = createService(baseDocs);
    const page = await service.listTenants({ search: 'café', limit: 1 });
    expect(page.data).toHaveLength(1);
    expect(page.data[0].id).toBe('t_1');
    expect(page.meta.nextCursor).toBe('t_1');
    expect(page.meta.total).toBe(2);
  });

  it('returns empty page when search matches nothing', async () => {
    const service = createService(baseDocs);
    const page = await service.listTenants({ search: 'xyz' });
    expect(page.data).toEqual([]);
    expect(page.meta.nextCursor).toBeNull();
    expect(page.meta.total).toBe(0);
  });
});

describe('SuperTenantsService plan removal (S7)', () => {
  const base = {
    name: 'Café Sol',
    status: 'active',
    createdAt: '2026-12-13T00:00:00.000Z',
  };

  it('creates a tenant record without a plan property', async () => {
    const { service, set } = createService(base);

    const record = await service.createTenant({ name: 'Café Sol' });

    expect(record).not.toHaveProperty('plan');
    const written = set.mock.calls[0][0] as Record<string, unknown>;
    expect(written).not.toHaveProperty('plan');
  });

  it('never returns a plan from legacy documents that still carry one', async () => {
    const { service } = createService({ ...base, plan: 'pro' });

    const single = await service.getTenant('t_cafe');
    const list = await service.listTenants();

    expect(single).not.toHaveProperty('plan');
    expect(list.data[0]).not.toHaveProperty('plan');
  });

  it('does not propagate plan through updates', async () => {
    const { service, set } = createService({ ...base, plan: 'pro' });

    const updated = await service.updateTenant('t_cafe', {
      name: 'Café Sol 2',
    });

    expect(updated).not.toHaveProperty('plan');
    const written = set.mock.calls[0][0] as Record<string, unknown>;
    expect(written).not.toHaveProperty('plan');
  });
});

/**
 * The seed must be able to reuse this service while keeping the ids its docs
 * and `SEED_*` variables promise (`tenants/t_aviento`, `campaigns/aviento`),
 * so the explicit id/slug path has to exist here rather than next to it.
 */
describe('SuperTenantsService.createTenant explicit id & slug', () => {
  function createService() {
    const tenantSet = vi.fn(async () => undefined);
    const campaignSet = vi.fn(async () => undefined);
    const tenantDoc = vi.fn((id?: string) => ({
      id: id ?? 't_generated',
      set: tenantSet,
    }));
    const campaignDoc = vi.fn((id?: string) => ({
      id: id ?? 'c_generated',
      set: campaignSet,
    }));
    const firestore = {
      collection: vi.fn((name: string) =>
        name === 'tenants' ? { doc: tenantDoc } : { doc: campaignDoc },
      ),
    };
    const firebaseService = { firestore } as unknown as FirebaseService;
    return {
      service: new SuperTenantsService(firebaseService),
      tenantDoc,
      campaignDoc,
      tenantSet,
      campaignSet,
    };
  }

  it('writes the tenant and its default campaign under the requested id and slug', async () => {
    const { service, tenantDoc, campaignDoc, tenantSet, campaignSet } =
      createService();

    const record = await service.createTenant(
      { name: 'Adviento' },
      { id: 't_aviento', campaignSlug: 'aviento' },
    );

    expect(tenantDoc).toHaveBeenCalledWith('t_aviento');
    expect(record.id).toBe('t_aviento');
    expect(campaignDoc).toHaveBeenCalledWith('aviento');

    const tenant = tenantSet.mock.calls[0][0] as Record<string, unknown>;
    expect(tenant).toMatchObject({
      id: 't_aviento',
      name: 'Adviento',
      status: 'active',
    });

    const campaign = campaignSet.mock.calls[0][0] as Record<string, unknown>;
    expect(campaign).toMatchObject({
      slug: 'aviento',
      tenantId: 't_aviento',
      status: 'draft',
    });
  });

  it('keeps generated ids and slug when no options are given', async () => {
    const { service, tenantDoc, campaignDoc, campaignSet } = createService();

    const record = await service.createTenant({ name: 'Café Sol' });

    expect(tenantDoc).toHaveBeenCalledTimes(1);
    expect(record.id).toBe('t_generated');
    const generatedSlug = campaignDoc.mock.calls[0][0] as string;
    expect(generatedSlug).toContain('cafe-sol');
    expect(campaignSet).toHaveBeenCalledTimes(1);
  });
});

describe('SuperTenantsService.deleteTenant logical delete (S6)', () => {
  function createDeleteService(existing = true) {
    const set = vi.fn(async () => undefined);
    const docDelete = vi.fn(async () => undefined);
    const docRef = {
      id: 't_cafe',
      set,
      delete: docDelete,
      get: async () => ({
        exists: existing,
        data: () => ({
          name: 'Café Norte',
          status: 'active',
          createdAt: '2026-01-01T00:00:00.000Z',
        }),
      }),
    };
    const tenantsCollection = { doc: vi.fn(() => docRef) };
    // Any collection resolves to the tenants mock: a cascade or guard query
    // (users/campaigns) would blow up on `.where`, failing these tests.
    const firestore = { collection: vi.fn(() => tenantsCollection) };
    const service = new SuperTenantsService(
      { firestore } as unknown as FirebaseService,
    );
    return { service, set, docDelete, firestore };
  }

  it('marks the tenant as suspended instead of deleting it (S6)', async () => {
    const { service, set, docDelete, firestore } = createDeleteService();

    await service.deleteTenant('t_cafe');

    expect(set).toHaveBeenCalledWith({ status: 'suspended' }, { merge: true });
    expect(docDelete).not.toHaveBeenCalled();
    // No cross-collection cascade and no active-admin/campaign guard: the
    // document survives, so nothing else needs checking before the update.
    expect(firestore.collection).not.toHaveBeenCalledWith('users');
    expect(firestore.collection).not.toHaveBeenCalledWith('campaigns');
  });

  it('is idempotent: a second delete keeps the tenant suspended (S6)', async () => {
    const { service, set } = createDeleteService();

    await service.deleteTenant('t_cafe');
    await service.deleteTenant('t_cafe');

    expect(set).toHaveBeenCalledTimes(2);
  });

  it('reverts through updateTenant with status=active (S6)', async () => {
    const { service, set } = createDeleteService();

    await service.deleteTenant('t_cafe');
    const record = await service.updateTenant('t_cafe', { status: 'active' });

    expect(record.status).toBe('active');
    expect(set).toHaveBeenLastCalledWith({
      id: 't_cafe',
      name: 'Café Norte',
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('still answers 404 for an unknown tenant (S6)', async () => {
    const { service, set } = createDeleteService(false);

    const error = await service.deleteTenant('t_404').catch((e: unknown) => e);

    expect((error as HttpException).getStatus()).toBe(404);
    expect(set).not.toHaveBeenCalled();
  });
});

describe('SuperTenantsService.updateTenant → campaign nombre sync (S9)', () => {
  function syncService(
    tenantData: Record<string, unknown> | null,
    campaignFound = true,
  ) {
    const tenantSet = vi.fn(async () => undefined);
    const tenantDocRef = {
      id: 't_cafe',
      set: tenantSet,
      get: async () => ({
        exists: tenantData !== null,
        data: () => tenantData ?? {},
      }),
    };
    const tenantsCollection = { doc: vi.fn(() => tenantDocRef) };

    const campaignUpdate = vi.fn(async () => undefined);
    const campaignDocRef = { id: 'c_aviento', update: campaignUpdate };
    const campaignGet = vi.fn(async () =>
      campaignFound
        ? { empty: false, docs: [{ ref: campaignDocRef }] }
        : { empty: true, docs: [] },
    );
    const campaignsCollection = {
      where: vi.fn(() => ({ limit: vi.fn(() => ({ get: campaignGet })) })),
    };

    const firestore = {
      collection: vi.fn((name: string) =>
        name === 'tenants' ? tenantsCollection : campaignsCollection,
      ),
    };
    const service = new SuperTenantsService(
      { firestore } as unknown as FirebaseService,
    );
    return { service, tenantSet, campaignUpdate };
  }

  it('propagates a tenant rename to the campaign config.negocio.nombre', async () => {
    const { service, tenantSet, campaignUpdate } = syncService({
      name: 'Café Sol',
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const record = await service.updateTenant('t_cafe', {
      name: 'Café Sol 2',
    });

    expect(record.name).toBe('Café Sol 2');
    expect(
      (tenantSet.mock.calls[0][0] as Record<string, unknown>),
    ).toMatchObject({ name: 'Café Sol 2' });
    expect(campaignUpdate).toHaveBeenCalledWith({
      'config.negocio.nombre': 'Café Sol 2',
    });
  });

  it('does not touch the campaign when the name is unchanged', async () => {
    const { service, campaignUpdate } = syncService({
      name: 'Café Sol',
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    await service.updateTenant('t_cafe', { name: 'Café Sol' });

    expect(campaignUpdate).not.toHaveBeenCalled();
  });

  it('succeeds and skips silently when the tenant has no campaign', async () => {
    const { service, tenantSet, campaignUpdate } = syncService(
      {
        name: 'Café Sol',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      false,
    );

    const record = await service.updateTenant('t_cafe', {
      name: 'Café Sol 2',
    });

    expect(record.name).toBe('Café Sol 2');
    expect(
      (tenantSet.mock.calls[0][0] as Record<string, unknown>).name,
    ).toBe('Café Sol 2');
    expect(campaignUpdate).not.toHaveBeenCalled();
  });

  it('still answers 404 for an unknown tenant', async () => {
    const { service } = syncService(null);

    const error = await service
      .updateTenant('t_404', { name: 'X' })
      .catch((e: unknown) => e);
    expect((error as HttpException).getStatus()).toBe(404);
  });
});
