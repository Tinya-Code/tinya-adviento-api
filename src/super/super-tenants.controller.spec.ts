import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';
import { SuperTenantsController } from './super-tenants.controller.js';
import type { SuperTenantsService } from './super-tenants.service.js';

function createController() {
  const tenantsService = {
    listTenants: vi.fn(),
    getTenant: vi.fn(),
    createTenant: vi.fn(),
    updateTenant: vi.fn(),
    deleteTenant: vi.fn(),
  } as unknown as SuperTenantsService;
  const controller = new SuperTenantsController(tenantsService);
  return { controller, tenantsService };
}

describe('SuperTenantsController', () => {
  it('maps PATCH :key to the same path as PUT :key (S1)', () => {
    const patchMeta = Reflect.getMetadata(
      METHOD_METADATA,
      SuperTenantsController.prototype.patchTenant,
    );
    const patchPath = Reflect.getMetadata(
      PATH_METADATA,
      SuperTenantsController.prototype.patchTenant,
    );
    const putPath = Reflect.getMetadata(
      PATH_METADATA,
      SuperTenantsController.prototype.updateTenant,
    );

    expect(patchMeta).toBe(RequestMethod.PATCH);
    expect(patchPath).toBe(putPath);
  });

  it('PATCH delegates to updateTenant like PUT', async () => {
    const { controller, tenantsService } = createController();
    const dto = { name: 'Kiosco Actualizado' } as any;
    const expected = { id: 'k1', name: 'Kiosco Actualizado' };
    tenantsService.updateTenant.mockResolvedValue(expected);

    const result = await controller.patchTenant('k1', dto);

    expect(tenantsService.updateTenant).toHaveBeenCalledOnce();
    expect(tenantsService.updateTenant).toHaveBeenCalledWith('k1', dto);
    expect(result).toEqual({ data: expected });
  });
});
