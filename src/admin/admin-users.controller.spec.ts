import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';
import { AdminUsersController } from './admin-users.controller.js';
import type { AdminUsersService } from './admin-users.service.js';

function createController() {
  const adminUsersService = {
    listUsers: vi.fn(),
    getUser: vi.fn(),
    updateUser: vi.fn(),
    deleteUser: vi.fn(),
    destroyUser: vi.fn(),
  } as unknown as AdminUsersService;
  const controller = new AdminUsersController(adminUsersService);
  return { controller, adminUsersService };
}

describe('AdminUsersController', () => {
  const caller = { id: 'a1', email: '', name: 'Admin', role: 'admin' as const, tenantId: 'tenant-1' };

  it('delegates to adminUsersService.listUsers with the session caller', async () => {
    const { controller, adminUsersService } = createController();
    const expected = [
      { id: 'u1', name: 'Ana', phone: '+5491111111111', role: 'usuario', status: 'active' },
    ];
    adminUsersService.listUsers.mockResolvedValue(expected);

    const result = await controller.listUsers(caller);

    expect(adminUsersService.listUsers).toHaveBeenCalledOnce();
    expect(adminUsersService.listUsers).toHaveBeenCalledWith(
      caller,
      undefined,
      { limit: undefined, cursor: undefined },
    );
    expect(result).toBe(expected);
  });

  it('forwards the explicit tenantId query param to the service (S4)', async () => {
    const { controller, adminUsersService } = createController();
    adminUsersService.listUsers.mockResolvedValue([]);

    await controller.listUsers(caller, 'tenant-root');

    expect(adminUsersService.listUsers).toHaveBeenCalledWith(
      caller,
      'tenant-root',
      { limit: undefined, cursor: undefined },
    );
  });

  it('delegates getUser with the session caller (edit load)', async () => {
    const { controller, adminUsersService } = createController();
    const row = {
      id: 'u1',
      name: 'Ana',
      phone: '+5491111111111',
      role: 'usuario' as const,
      status: 'active',
    };
    adminUsersService.getUser.mockResolvedValue(row);

    const result = await controller.getUser('u1', caller, 'tenant-1');

    expect(adminUsersService.getUser).toHaveBeenCalledOnce();
    expect(adminUsersService.getUser).toHaveBeenCalledWith('u1', caller, 'tenant-1');
    expect(result).toEqual({ data: row });
  });

  it('updates a client user by key (name + phone)', async () => {
    const { controller, adminUsersService } = createController();
    const updated = {
      id: 'u1',
      name: 'Ana Updated',
      phone: '549112345678',
      role: 'usuario' as const,
      status: 'active',
    };
    adminUsersService.updateUser.mockResolvedValue(updated);

    const result = await controller.updateUser(
      'u1',
      {
        name: 'Ana Updated',
        phone: '+54 9 11 2345678',
      },
      caller,
      'tenant-1',
    );

    expect(adminUsersService.updateUser).toHaveBeenCalledOnce();
    expect(adminUsersService.updateUser).toHaveBeenCalledWith('u1', {
      name: 'Ana Updated',
      phone: '+54 9 11 2345678',
    }, caller, 'tenant-1');
    expect(result).toEqual({ data: updated });
  });

  it('maps PATCH :key to the same path as PUT :key (S1)', () => {
    const patchMeta = Reflect.getMetadata(
      METHOD_METADATA,
      AdminUsersController.prototype.patchUser,
    );
    const patchPath = Reflect.getMetadata(
      PATH_METADATA,
      AdminUsersController.prototype.patchUser,
    );
    const putPath = Reflect.getMetadata(
      PATH_METADATA,
      AdminUsersController.prototype.updateUser,
    );

    expect(patchMeta).toBe(RequestMethod.PATCH);
    expect(patchPath).toBe(putPath);
  });

  it('PATCH delegates to updateUser like PUT (partial name + phone)', async () => {
    const { controller, adminUsersService } = createController();
    const updated = {
      id: 'u1',
      name: 'Ana Patched',
      phone: '549112345678',
      role: 'usuario' as const,
      status: 'active',
    };
    adminUsersService.updateUser.mockResolvedValue(updated);

    const result = await controller.patchUser(
      'u1',
      { name: 'Ana Patched' },
      caller,
      'tenant-1',
    );

    expect(adminUsersService.updateUser).toHaveBeenCalledOnce();
    expect(adminUsersService.updateUser).toHaveBeenCalledWith(
      'u1',
      { name: 'Ana Patched' },
      caller,
      'tenant-1',
    );
    expect(result).toEqual({ data: updated });
  });

  it('deletes a client user by key', async () => {
    const { controller, adminUsersService } = createController();
    adminUsersService.deleteUser.mockResolvedValue(undefined);

    const result = await controller.deleteUser('u1', caller, 'tenant-1');

    expect(adminUsersService.deleteUser).toHaveBeenCalledOnce();
    expect(adminUsersService.deleteUser).toHaveBeenCalledWith('u1', caller, 'tenant-1');
    expect(result).toBeUndefined();
  });

  it('destroys a client user by key (permanent delete)', async () => {
    const { controller, adminUsersService } = createController();
    adminUsersService.destroyUser.mockResolvedValue(undefined);

    const result = await controller.destroyUser('u1', caller, 'tenant-1');

    expect(adminUsersService.destroyUser).toHaveBeenCalledOnce();
    expect(adminUsersService.destroyUser).toHaveBeenCalledWith('u1', caller, 'tenant-1');
    expect(result).toBeUndefined();
  });
});
