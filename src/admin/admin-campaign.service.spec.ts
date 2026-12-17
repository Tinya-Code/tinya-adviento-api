import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { CampaignDocument } from '../common/types/campaign.types.js';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { resolveTenantCampaign } from './admin-campaign.helper.js';
import { AdminCampaignService } from './admin-campaign.service.js';

// Module function, not injectable: stub it so the service under test gets a
// campaign without touching Firestore lookups (same pattern as the days spec).
vi.mock('./admin-campaign.helper.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./admin-campaign.helper.js')>()),
  resolveTenantCampaign: vi.fn(),
}));

const sessionUser = { id: 'a1', role: 'admin' as const, tenantId: 't1' } as any;
const firebase = {} as FirebaseService;

function serviceFor(campaign: Partial<CampaignDocument>): AdminCampaignService {
  vi.mocked(resolveTenantCampaign).mockResolvedValueOnce({
    id: 'c1',
    slug: 'aviento',
    tenantId: 't1',
    status: 'live',
    config: {},
    ...campaign,
  } as CampaignDocument);
  return new AdminCampaignService(firebase);
}

describe('AdminCampaignService.getCurrentCampaign status injection (S4)', () => {
  it('injects the document status into config so the admin form reads it', async () => {
    const service = serviceFor({ status: 'live' });

    const result = await service.getCurrentCampaign(sessionUser);

    expect(result.status).toBe('live');
    expect(result.config.status).toBe('live');
  });

  it('answers draft for a document without status — never undefined (S4)', async () => {
    const service = serviceFor({ status: undefined as never });

    const result = await service.getCurrentCampaign(sessionUser);

    // The form field has `default: 'draft'`; an undefined config.status makes
    // that default fire on first save and silently flip the campaign.
    expect(result.config.status).toBe('draft');
  });
});

describe('AdminCampaignService.updateCurrentCampaign → tenant nombre sync (S9)', () => {
  const sessionUser = { id: 'a1', role: 'admin' as const, tenantId: 't1' } as any;

  function firebaseWithTenantUpdate() {
    const tenantUpdate = vi.fn(async () => undefined);
    const campaignUpdate = vi.fn(async () => undefined);
    const firebase = {
      firestore: {
        collection: vi.fn((name: string) => {
          if (name === 'tenants') {
            return { doc: vi.fn(() => ({ update: tenantUpdate })) };
          }
          return { doc: vi.fn(() => ({ update: campaignUpdate })) };
        }),
      },
    } as unknown as FirebaseService;
    return { firebase, tenantUpdate, campaignUpdate };
  }

  function serviceWith(
    campaign: Partial<CampaignDocument>,
    firebase: FirebaseService,
  ): AdminCampaignService {
    vi.mocked(resolveTenantCampaign).mockResolvedValueOnce({
      id: 'c1',
      slug: 'aviento',
      tenantId: 't1',
      status: 'live',
      config: {},
      ...campaign,
    } as CampaignDocument);
    return new AdminCampaignService(firebase);
  }

  it('propagates a negocio.nombre change to tenants/{tenantId}.name', async () => {
    const { firebase, tenantUpdate } = firebaseWithTenantUpdate();
    const service = serviceWith(
      { tenantId: 't1', config: { negocio: { nombre: 'Adviento' } } },
      firebase,
    );

    const result = await service.updateCurrentCampaign(sessionUser, {
      config: { negocio: { nombre: 'Adviento 2' } },
    });

    expect(result.config.negocio?.nombre).toBe('Adviento 2');
    expect(tenantUpdate).toHaveBeenCalledWith({ name: 'Adviento 2' });
  });

  it('reads nombre from a direct config body, not from the raw wrapper', async () => {
    const { firebase, tenantUpdate } = firebaseWithTenantUpdate();
    const service = serviceWith(
      { tenantId: 't1', config: { negocio: { nombre: 'Adviento' } } },
      firebase,
    );

    await service.updateCurrentCampaign(sessionUser, {
      negocio: { nombre: 'Direct' },
    });

    expect(tenantUpdate).toHaveBeenCalledWith({ name: 'Direct' });
  });

  it('does not write the tenant when nombre is unchanged', async () => {
    const { firebase, tenantUpdate } = firebaseWithTenantUpdate();
    const service = serviceWith(
      { tenantId: 't1', config: { negocio: { nombre: 'Adviento' } } },
      firebase,
    );

    await service.updateCurrentCampaign(sessionUser, {
      config: { negocio: { nombre: 'Adviento' } },
    });

    expect(tenantUpdate).not.toHaveBeenCalled();
  });

  it('skips the sync for legacy campaigns without tenantId', async () => {
    const { firebase, tenantUpdate } = firebaseWithTenantUpdate();
    const service = serviceWith(
      {
        tenantId: undefined,
        config: { negocio: { nombre: 'Adviento' } },
      },
      firebase,
    );

    await service.updateCurrentCampaign(sessionUser, {
      config: { negocio: { nombre: 'Adviento 2' } },
    });

    expect(tenantUpdate).not.toHaveBeenCalled();
  });

  it('succeeds and skips silently when the tenant doc is missing', async () => {
    const { firebase, tenantUpdate } = firebaseWithTenantUpdate();
    tenantUpdate.mockImplementation(async () => {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Tenant not found',
      });
    });
    const service = serviceWith(
      { tenantId: 't1', config: { negocio: { nombre: 'Adviento' } } },
      firebase,
    );

    const result = await service.updateCurrentCampaign(sessionUser, {
      config: { negocio: { nombre: 'Adviento 2' } },
    });

    expect(result.config.negocio?.nombre).toBe('Adviento 2');
    expect(tenantUpdate).toHaveBeenCalled();
  });
});

// adviento-config-cleanup S1-S3: el save limpia los grupos de UI que el API
// no posee — un documento legado con `nieve`/`diseno` completo/`intro`
// completo se sanea en el primer guardado y no vuelve a servirse ni a
// acumularse (sanitizeCampaignConfig se encarga de la lectura pública).
describe('AdminCampaignService.updateCurrentCampaign · strips UI-owned groups (S1-S3)', () => {
  function serviceWithLegacyConfig() {
    const campaignUpdate = vi.fn(async () => undefined);
    const firebase = {
      firestore: {
        collection: vi.fn(() => ({
          doc: vi.fn(() => ({ update: campaignUpdate })),
        })),
      },
    } as unknown as FirebaseService;
    vi.mocked(resolveTenantCampaign).mockResolvedValueOnce({
      id: 'c1',
      slug: 'aviento',
      tenantId: 't1',
      status: 'live',
      config: {
        diseno: { tipo: 'clasico', icono: '🎁', columnas: 6 },
        intro: { animacion: 'galleta', globo: '¡Hola!', duracion: 6 },
        nieve: { activa: true, cantidad: 140 },
        pagina: { titulo: 'Calendario' },
      },
    } as CampaignDocument);
    return { service: new AdminCampaignService(firebase), campaignUpdate };
  }

  it('saves only the API-owned UI keys, cleaning legacy documents', async () => {
    const { service, campaignUpdate } = serviceWithLegacyConfig();

    const result = await service.updateCurrentCampaign(sessionUser, {
      config: { tema: 'polar' },
    });

    expect(result.config.nieve).toBeUndefined();
    expect(result.config.diseno).toEqual({ tipo: 'clasico' });
    expect(result.config.intro).toEqual({ animacion: 'galleta' });
    // Los grupos de dominio no se tocan.
    expect(result.config.pagina).toEqual({ titulo: 'Calendario' });
    expect(result.config.tema).toBe('polar');
    expect(campaignUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          diseno: { tipo: 'clasico' },
          intro: { animacion: 'galleta' },
        }),
      }),
    );
  });
});

describe('AdminCampaignService campaign slug exposure (multi-tenant-links S4)', () => {
  it('injects campaign.slug into config on GET and strips incoming slug on PUT', async () => {
    const campaignUpdate = vi.fn(async () => undefined);
    const firebase = {
      firestore: {
        collection: vi.fn(() => ({
          doc: vi.fn(() => ({ update: campaignUpdate })),
        })),
      },
    } as unknown as FirebaseService;
    const campaignDoc: CampaignDocument = {
      id: 'c1',
      slug: 'cafe-sol',
      tenantId: 't1',
      status: 'live',
      config: { negocio: { nombre: 'Café Sol' } },
    };
    vi.mocked(resolveTenantCampaign).mockResolvedValue(campaignDoc);
    const service = new AdminCampaignService(firebase);

    const fetched = await service.getCurrentCampaign(sessionUser);
    expect(fetched.config['slug']).toBe('cafe-sol');

    const updated = await service.updateCurrentCampaign(sessionUser, {
      config: { slug: 'tampered', tema: 'polar' },
    });
    expect(updated.config['slug']).toBe('cafe-sol');
    const savedConfig = campaignUpdate.mock.calls[0][0].config as Record<string, unknown>;
    expect('slug' in savedConfig).toBe(false);
  });
});
