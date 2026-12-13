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
  const campaignsCollection = {
    doc: vi.fn(() => ({ set: campaignSet })),
  };

  const firestore = {
    collection: vi.fn((name: string) =>
      name === 'tenants' ? tenantsCollection : campaignsCollection,
    ),
  };
  const firebaseService = { firestore } as unknown as FirebaseService;

  return { service: new SuperTenantsService(firebaseService), set };
}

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
    expect(list[0]).not.toHaveProperty('plan');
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
