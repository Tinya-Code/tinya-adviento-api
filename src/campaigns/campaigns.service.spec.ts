import { describe, expect, it, vi } from 'vitest';

import { CampaignsService } from './campaigns.service.js';
import type { FirebaseService } from '../firebase/firebase.service.js';

interface FirestoreMock {
  collection: ReturnType<typeof vi.fn>;
  runTransaction: ReturnType<typeof vi.fn>;
}

const FULL_CONFIG = {
  calendario: { totalDias: 24, fechaInicio: '2026-12-01' },
  dias: {},
};

function makeService(data?: Record<string, unknown>): {
  service: CampaignsService;
  firestore: FirestoreMock;
  campaignDoc: { get: ReturnType<typeof vi.fn>; collection: ReturnType<typeof vi.fn> };
  tx: { get: ReturnType<typeof vi.fn>; set: ReturnType<typeof vi.fn> };
} {
  const campaignData = data ?? { id: 'c1', slug: 'aviento', status: 'live', config: {} };
  const campaignDoc = {
    get: vi.fn().mockResolvedValue({
      exists: true,
      data: () => campaignData,
    }),
    collection: vi.fn().mockReturnValue({
      doc: vi.fn().mockReturnValue({ get: vi.fn() }),
    }),
  };
  const campaignsCollection = {
    doc: vi.fn().mockReturnValue(campaignDoc),
    where: vi.fn(),
  };
  const tx = {
    get: vi.fn().mockResolvedValue({ exists: false, data: () => undefined }),
    set: vi.fn(),
  };
  const firestore: FirestoreMock = {
    collection: vi.fn().mockReturnValue(campaignsCollection),
    runTransaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const service = new CampaignsService({ firestore } as unknown as FirebaseService);
  return { service, firestore, campaignDoc, tx };
}

describe('CampaignsService.getPublicCampaignBySlug (public route)', () => {
  it('without clientId skips the opens query and reports openedDays: []', async () => {
    const { service, firestore, campaignDoc } = makeService();

    const result = await service.getPublicCampaignBySlug('aviento');

    expect(result.slug).toBe('aviento');
    expect(result.openedDays).toEqual([]);
    // Only the campaign lookup runs; no `opens/{clientId}` read without identity.
    expect(firestore.collection).toHaveBeenCalledTimes(1);
    expect(campaignDoc.collection).not.toHaveBeenCalled();
  });

  it('with clientId reads the opens doc for that client', async () => {
    const { service, campaignDoc } = makeService();
    const opensDoc = {
      get: vi.fn().mockResolvedValue({
        exists: true,
        data: () => ({ days: [2, 5] }),
      }),
    };
    campaignDoc.collection.mockReturnValue({
      doc: vi.fn().mockReturnValue(opensDoc),
    });

    const result = await service.getPublicCampaignBySlug('aviento', 'client-1');

    expect(result.openedDays).toEqual([2, 5]);
    expect(campaignDoc.collection).toHaveBeenCalledWith('opens');
  });

  // adviento-config-cleanup S8: la respuesta pública expone `tenantId`
  // para que el guard del front compare con el tenant de la sesión
  // (mismo criterio both-present que S11a en openDay).
  it('exposes tenantId so the client guard can match the session tenant', async () => {
    const { service } = makeService({
      id: 'c1',
      slug: 'aviento',
      status: 'live',
      tenantId: 'tenant-1',
      config: FULL_CONFIG,
    });

    const result = await service.getPublicCampaignBySlug('aviento');

    expect(result.tenantId).toBe('tenant-1');
  });

  it('omits tenantId for a legacy campaign without one (both-present rule)', async () => {
    const { service } = makeService({
      id: 'c1',
      slug: 'aviento',
      status: 'live',
      config: FULL_CONFIG,
    });

    const result = await service.getPublicCampaignBySlug('aviento');

    expect(result.tenantId).toBeUndefined();
  });
});

/** Caller shape of `openDay` (S11a): identity + optional tenant binding. */
function client(tenantId?: string, role: 'usuario' | 'superadmin' = 'usuario') {
  return {
    id: 'u1',
    email: '',
    name: 'Cliente',
    role,
    ...(tenantId ? { tenantId } : {}),
  };
}

describe('CampaignsService.openDay tenant gate (S11a)', () => {
  const TENANTED = {
    id: 'c1',
    slug: 'aviento',
    status: 'live',
    tenantId: 'tenant-1',
    config: FULL_CONFIG,
  };

  it('hides a campaign of another tenant with 404 (no existence leak)', async () => {
    const { service, firestore } = makeService({ ...TENANTED, tenantId: 'tenant-2' });

    await expect(
      service.openDay('c1', '3', client('tenant-1')),
    ).rejects.toMatchObject({ status: 404 });
    expect(firestore.runTransaction).not.toHaveBeenCalled();
  });

  it('opens a day for a caller of the same tenant', async () => {
    const { service } = makeService(TENANTED);

    const result = await service.openDay('c1', '3', client('tenant-1'));

    expect(result.openedDays).toEqual([3]);
  });

  it('allows a caller without tenant (legacy transitional)', async () => {
    const { service } = makeService(TENANTED);

    const result = await service.openDay('c1', '3', client());

    expect(result.openedDays).toEqual([3]);
  });

  it('allows a campaign without tenantId (legacy campaign)', async () => {
    const { tenantId: _omit, ...legacy } = TENANTED;
    const { service } = makeService(legacy);

    const result = await service.openDay('c1', '3', client('tenant-1'));

    expect(result.openedDays).toEqual([3]);
  });

  it('lets a superadmin open regardless of tenant', async () => {
    const { service } = makeService({ ...TENANTED, tenantId: 'tenant-2' });

    const result = await service.openDay('c1', '3', client(undefined, 'superadmin'));

    expect(result.openedDays).toEqual([3]);
  });
});

describe('CampaignsService missing config (S11d)', () => {
  it('serves a safe default config when the document has none', async () => {
    const { service } = makeService({
      id: 'c1',
      slug: 'aviento',
      status: 'live',
      tenantId: 'tenant-1',
    });

    const result = await service.getPublicCampaignBySlug('aviento');

    expect(result.config.calendario.totalDias).toBe(0);
    expect(result.config.dias).toEqual({});
  });

  it('rejects openDay with 400 (not 500) when the document has no config', async () => {
    const { service } = makeService({
      id: 'c1',
      slug: 'aviento',
      status: 'live',
      tenantId: 'tenant-1',
    });

    await expect(
      service.openDay('c1', '3', client('tenant-1')),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe('CampaignsService.listLiveCampaigns (multi-tenant-links S3)', () => {
  it('returns only live campaigns with slug, nombre and logo sorted by nombre', async () => {
    const docs = [
      {
        slug: 'zeta',
        status: 'live',
        config: { negocio: { nombre: 'Zeta Café', logo: '☕' } },
      },
      {
        slug: 'borrador',
        status: 'draft',
        config: { negocio: { nombre: 'Borrador', logo: '🧪' } },
      },
      {
        slug: 'alfa',
        status: 'live',
        config: { negocio: { nombre: 'Alfa Bakery', logo: '🥐' } },
      },
      {
        slug: 'pausada',
        status: 'paused',
        config: { negocio: { nombre: 'Pausada', logo: '⏸️' } },
      },
    ];
    const where = vi.fn().mockReturnValue({
      get: vi.fn().mockResolvedValue({
        docs: docs
          .filter((d) => d.status === 'live')
          .map((d) => ({ data: () => d })),
      }),
    });
    const firestore = {
      collection: vi.fn().mockReturnValue({ where }),
    };
    const service = new CampaignsService({ firestore } as unknown as FirebaseService);

    const list = await service.listLiveCampaigns();

    expect(where).toHaveBeenCalledWith('status', '==', 'live');
    expect(list).toEqual([
      { slug: 'alfa', nombre: 'Alfa Bakery', logo: '🥐' },
      { slug: 'zeta', nombre: 'Zeta Café', logo: '☕' },
    ]);
  });

  it('excludes live campaigns whose tenant is suspended', async () => {
    const docs = [
      {
        slug: 'activo',
        status: 'live',
        tenantId: 't_active',
        config: { negocio: { nombre: 'Activo Café', logo: '☕' } },
      },
      {
        slug: 'suspendido',
        status: 'live',
        tenantId: 't_suspended',
        config: { negocio: { nombre: 'Suspendido Shop', logo: '🛑' } },
      },
      {
        slug: 'legacy',
        status: 'live',
        config: { negocio: { nombre: 'Legacy Biz', logo: '🎄' } },
      },
    ];
    const tenants: Record<string, { status: string }> = {
      t_active: { status: 'active' },
      t_suspended: { status: 'suspended' },
    };
    const firestore = {
      collection: vi.fn((name: string) => {
        if (name === 'campaigns') {
          return {
            where: vi.fn().mockReturnValue({
              get: vi.fn().mockResolvedValue({
                docs: docs.map((d) => ({ data: () => d })),
              }),
            }),
          };
        }
        return {
          doc: vi.fn((id: string) => ({
            get: vi.fn().mockResolvedValue({
              exists: Boolean(tenants[id]),
              data: () => tenants[id],
            }),
          })),
        };
      }),
    };
    const service = new CampaignsService({ firestore } as unknown as FirebaseService);

    const list = await service.listLiveCampaigns();

    expect(list).toEqual([
      { slug: 'activo', nombre: 'Activo Café', logo: '☕' },
      { slug: 'legacy', nombre: 'Legacy Biz', logo: '🎄' },
    ]);
  });

  it('throws NotFoundException on getPublicCampaignBySlug when tenant is suspended', async () => {
    const firestore = {
      collection: vi.fn((name: string) => {
        if (name === 'campaigns') {
          return {
            doc: vi.fn().mockReturnValue({
              get: vi.fn().mockResolvedValue({
                exists: true,
                data: () => ({
                  id: 'c1',
                  slug: 'suspendido',
                  status: 'live',
                  tenantId: 't_suspended',
                  config: FULL_CONFIG,
                }),
              }),
            }),
          };
        }
        return {
          doc: vi.fn().mockReturnValue({
            get: vi.fn().mockResolvedValue({
              exists: true,
              data: () => ({ status: 'suspended' }),
            }),
          }),
        };
      }),
    };
    const service = new CampaignsService({ firestore } as unknown as FirebaseService);

    await expect(
      service.getPublicCampaignBySlug('suspendido'),
    ).rejects.toThrow('Campaign not found');
  });
});
