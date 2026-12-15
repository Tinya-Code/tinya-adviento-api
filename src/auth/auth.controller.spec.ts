import { describe, expect, it, vi } from 'vitest';
import { AuthController } from './auth.controller.js';
import { LoginByPhoneDto } from './dto/login-by-phone.dto.js';

function createController(loginByPhoneImpl?: (phone: string) => unknown) {
  const authService = {
    loginByPhone: vi.fn(async (phone: string) => {
      if (loginByPhoneImpl) return loginByPhoneImpl(phone);
      return { token: 'session-token', user: { id: 'u_c', role: 'usuario' as const } };
    }),
    register: vi.fn(async () => ({ id: 'u_new', role: 'usuario' as const })),
  };
  return { controller: new AuthController(authService as any), authService };
}

describe('AuthController.loginByPhone', () => {
  it('delegates to authService.loginByPhone with phone', async () => {
    const { controller, authService } = createController();
    const dto = new LoginByPhoneDto();
    dto.phone = '+5491123456789';

    const result = await controller.loginByPhone(dto);

    expect(authService.loginByPhone).toHaveBeenCalledTimes(1);
    expect(authService.loginByPhone).toHaveBeenCalledWith('+5491123456789');
    expect(result).toMatchObject({ token: 'session-token' });
  });
});

describe('AuthController.register', () => {
  const dto = { name: 'Pedro', phone: '924932128' };

  it('passes the session tenant of a normal admin (S1)', async () => {
    const { controller, authService } = createController();

    await controller.register(dto as any, {
      id: 'a1',
      email: 'a@x.com',
      name: 'Admin',
      role: 'admin',
      tenantId: 'tenant-1',
    });

    expect(authService.register).toHaveBeenCalledWith('Pedro', '924932128', 'tenant-1');
  });

  it('ignores a spoofed ?tenantId for a normal admin', async () => {
    const { controller, authService } = createController();

    await controller.register(
      dto as any,
      { id: 'a1', email: 'a@x.com', name: 'Admin', role: 'admin', tenantId: 'tenant-1' },
      'tenant-evil',
    );

    expect(authService.register).toHaveBeenCalledWith('Pedro', '924932128', 'tenant-1');
  });

  it('honors an explicit ?tenantId for a superadmin (S4)', async () => {
    const { controller, authService } = createController();

    await controller.register(
      dto as any,
      { id: 's1', email: 's@x.com', name: 'Super', role: 'superadmin' },
      'tenant-2',
    );

    expect(authService.register).toHaveBeenCalledWith('Pedro', '924932128', 'tenant-2');
  });

  it('passes no tenant when a superadmin omits the query param', async () => {
    const { controller, authService } = createController();

    await controller.register(dto as any, {
      id: 's1',
      email: 's@x.com',
      name: 'Super',
      role: 'superadmin',
    });

    expect(authService.register).toHaveBeenCalledWith('Pedro', '924932128', undefined);
  });
});
