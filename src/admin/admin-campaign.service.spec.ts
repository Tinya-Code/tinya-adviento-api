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
