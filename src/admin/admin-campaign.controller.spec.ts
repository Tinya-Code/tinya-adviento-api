import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';
import { AdminCampaignController } from './admin-campaign.controller.js';
import type { AdminCampaignService } from './admin-campaign.service.js';

function createController() {
  const campaignService = {
    getCurrentCampaign: vi.fn(),
    updateCurrentCampaign: vi.fn(),
    applyDeadline: vi.fn(),
  } as unknown as AdminCampaignService;
  const controller = new AdminCampaignController(campaignService);
  return { controller, campaignService };
}

const user = { id: 'a1', email: '', name: 'Admin', role: 'admin' as const, tenantId: 't1' };

describe('AdminCampaignController', () => {
  it('maps PATCH to the same path as PUT (S1)', () => {
    const patchMeta = Reflect.getMetadata(
      METHOD_METADATA,
      AdminCampaignController.prototype.patchCurrent,
    );
    const patchPath = Reflect.getMetadata(
      PATH_METADATA,
      AdminCampaignController.prototype.patchCurrent,
    );
    const putPath = Reflect.getMetadata(
      PATH_METADATA,
      AdminCampaignController.prototype.updateCurrent,
    );

    expect(patchMeta).toBe(RequestMethod.PATCH);
    expect(patchPath).toBe(putPath);
  });

  it('PATCH delegates to updateCurrentCampaign like PUT', async () => {
    const { controller, campaignService } = createController();
    const body = { negocio: { nombre: 'Kiosco' } };
    const expected = { id: 'c1', config: body };
    campaignService.updateCurrentCampaign.mockResolvedValue(expected);

    const result = await controller.patchCurrent(user, body, 't1');

    expect(campaignService.updateCurrentCampaign).toHaveBeenCalledOnce();
    expect(campaignService.updateCurrentCampaign).toHaveBeenCalledWith(user, body, 't1');
    expect(result).toEqual({ data: expected });
  });
});
