import { describe, expect, it, vi } from 'vitest';

import { CampaignsService } from './campaigns.service.js';
import type { FirebaseService } from '../firebase/firebase.service.js';

interface FirestoreMock {
  collection: ReturnType<typeof vi.fn>;
}

function makeService(): {
  service: CampaignsService;
  firestore: FirestoreMock;
  campaignDoc: { get: ReturnType<typeof vi.fn>; collection: ReturnType<typeof vi.fn> };
} {
  const campaignDoc = {
    get: vi.fn().mockResolvedValue({
      exists: true,
      data: () => ({ id: 'c1', slug: 'aviento', status: 'live', config: {} }),
    }),
    collection: vi.fn(),
  };
  const campaignsCollection = {
    doc: vi.fn().mockReturnValue(campaignDoc),
    where: vi.fn(),
  };
  const firestore: FirestoreMock = {
    collection: vi.fn().mockReturnValue(campaignsCollection),
  };
  const service = new CampaignsService({ firestore } as unknown as FirebaseService);
  return { service, firestore, campaignDoc };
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
});
