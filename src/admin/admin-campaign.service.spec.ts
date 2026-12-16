import { describe, expect, it, vi } from 'vitest';

import type { CampaignDocument } from '../common/types/campaign.types.js';
import type { FirebaseService } from '../firebase/firebase.service.js';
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
