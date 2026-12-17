import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';
import { SuperAdminsController } from './super-admins.controller.js';
import type { SuperAdminsService } from './super-admins.service.js';

function createController() {
  const adminsService = {
    listAdmins: vi.fn(),
    getAdmin: vi.fn(),
    createAdmin: vi.fn(),
    updateAdmin: vi.fn(),
    deactivateAdmin: vi.fn(),
    destroyAdmin: vi.fn(),
  } as unknown as SuperAdminsService;
  const controller = new SuperAdminsController(adminsService);
  return { controller, adminsService };
}

describe('SuperAdminsController', () => {
  it('maps PATCH :key to the same path as PUT :key (S1)', () => {
    const patchMeta = Reflect.getMetadata(
      METHOD_METADATA,
      SuperAdminsController.prototype.patchAdmin,
    );
    const patchPath = Reflect.getMetadata(
      PATH_METADATA,
      SuperAdminsController.prototype.patchAdmin,
    );
    const putPath = Reflect.getMetadata(
      PATH_METADATA,
      SuperAdminsController.prototype.updateAdmin,
    );

    expect(patchMeta).toBe(RequestMethod.PATCH);
    expect(patchPath).toBe(putPath);
  });

  it('PATCH delegates to updateAdmin like PUT', async () => {
    const { controller, adminsService } = createController();
    const dto = { name: 'Ana' } as any;
    const expected = { uid: 'u1', name: 'Ana' };
    adminsService.updateAdmin.mockResolvedValue(expected);

    const result = await controller.patchAdmin('u1', dto);

    expect(adminsService.updateAdmin).toHaveBeenCalledOnce();
    expect(adminsService.updateAdmin).toHaveBeenCalledWith('u1', dto);
    expect(result).toEqual({ data: expected });
  });

  it('maps DELETE :key to deactivateAdmin (soft delete)', () => {
    const meta = Reflect.getMetadata(
      METHOD_METADATA,
      SuperAdminsController.prototype.deactivateAdmin,
    );
    const path = Reflect.getMetadata(
      PATH_METADATA,
      SuperAdminsController.prototype.deactivateAdmin,
    );

    expect(meta).toBe(RequestMethod.DELETE);
    expect(path).toBe(':key');
  });

  it('DELETE delegates to deactivateAdmin and answers 204-shaped', async () => {
    const { controller, adminsService } = createController();
    adminsService.deactivateAdmin.mockResolvedValue(undefined);

    const result = await controller.deactivateAdmin('u1');

    expect(adminsService.deactivateAdmin).toHaveBeenCalledOnce();
    expect(adminsService.deactivateAdmin).toHaveBeenCalledWith('u1');
    expect(result).toBeUndefined();
  });

  it('maps POST :key/actions/destroy to destroyAdmin', () => {
    const meta = Reflect.getMetadata(
      METHOD_METADATA,
      SuperAdminsController.prototype.destroyAdmin,
    );
    const path = Reflect.getMetadata(
      PATH_METADATA,
      SuperAdminsController.prototype.destroyAdmin,
    );

    expect(meta).toBe(RequestMethod.POST);
    expect(path).toBe(':key/actions/destroy');
  });

  it('POST destroy delegates to destroyAdmin and answers 204-shaped', async () => {
    const { controller, adminsService } = createController();
    adminsService.destroyAdmin.mockResolvedValue(undefined);

    const result = await controller.destroyAdmin('u1');

    expect(adminsService.destroyAdmin).toHaveBeenCalledOnce();
    expect(adminsService.destroyAdmin).toHaveBeenCalledWith('u1');
    expect(result).toBeUndefined();
  });
});
