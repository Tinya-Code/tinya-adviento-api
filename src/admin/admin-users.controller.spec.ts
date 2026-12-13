import { describe, expect, it, vi } from 'vitest';
import { AdminUsersController } from './admin-users.controller.js';
import type { AdminUsersService } from './admin-users.service.js';

function createController() {
  const adminUsersService = {
    listUsers: vi.fn(),
  } as unknown as AdminUsersService;
  const controller = new AdminUsersController(adminUsersService);
  return { controller, adminUsersService };
}

describe('AdminUsersController', () => {
  it('delegates to adminUsersService.listUsers', async () => {
    const { controller, adminUsersService } = createController();
    const expected = [
      { id: 'u1', name: 'Ana', phone: '+5491111111111', role: 'usuario', active: true },
    ];
    adminUsersService.listUsers.mockResolvedValue(expected);

    const result = await controller.listUsers();

    expect(adminUsersService.listUsers).toHaveBeenCalledOnce();
    expect(result).toBe(expected);
  });

  it('accepts and ignores the tenantId query param (clients are global)', async () => {
    const { controller, adminUsersService } = createController();
    adminUsersService.listUsers.mockResolvedValue([]);

    await controller.listUsers('tenant-root');

    expect(adminUsersService.listUsers).toHaveBeenCalledWith();
  });
});
