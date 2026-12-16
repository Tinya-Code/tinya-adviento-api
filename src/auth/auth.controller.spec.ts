import { HttpStatus } from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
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
    loginWithPassword: vi.fn(async () => ({
      token: 'tok',
      user: { id: 'a1', email: 'a@x.com', name: 'Admin', role: 'admin' as const, tenantId: 't1' },
    })),
    enrichSessionUser: vi.fn(async (user: Record<string, unknown>) => user),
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
    expect(authService.loginByPhone).toHaveBeenCalledWith('+5491123456789', {
      campaignSlug: undefined,
      tenantId: undefined,
    });
    expect(result).toMatchObject({ token: 'session-token' });
  });

  it('forwards campaignSlug and tenantId to authService.loginByPhone', async () => {
    const { controller, authService } = createController();
    const dto = new LoginByPhoneDto();
    dto.phone = '924932128';
    dto.campaignSlug = 'mia-beauty';
    dto.tenantId = 't_mia';

    await controller.loginByPhone(dto);

    expect(authService.loginByPhone).toHaveBeenCalledWith('924932128', {
      campaignSlug: 'mia-beauty',
      tenantId: 't_mia',
    });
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

  it('rejects missing tenant when a superadmin omits ?tenantId (400)', () => {
    const { controller, authService } = createController();

    expect(() =>
      controller.register(dto as any, {
        id: 's1',
        email: 's@x.com',
        name: 'Super',
        role: 'superadmin',
      }),
    ).toThrow(/tenantId is required/);

    expect(authService.register).not.toHaveBeenCalled();
  });
});

describe('AuthController.enrichment wiring (S8)', () => {
  const adminUser = {
    id: 'a1',
    email: 'a@x.com',
    name: 'Admin',
    role: 'admin' as const,
    tenantId: 't1',
  };

  it('me() enriches the session user before responding', async () => {
    const { controller, authService } = createController();
    authService.enrichSessionUser.mockResolvedValue({
      ...adminUser,
      tenantName: 'Café Sol',
    });

    const result = await controller.me(adminUser);

    expect(authService.enrichSessionUser).toHaveBeenCalledWith(adminUser);
    expect(result).toEqual({ user: { ...adminUser, tenantName: 'Café Sol' } });
  });

  it('login() passes the session user through enrichment', async () => {
    const { controller, authService } = createController();
    authService.enrichSessionUser.mockResolvedValue({
      ...adminUser,
      tenantName: 'Café Sol',
    });

    const result = await controller.login({ email: 'a@x.com', password: 'x' } as any);

    expect(authService.enrichSessionUser).toHaveBeenCalledWith(adminUser);
    expect(result.user).toMatchObject({ tenantName: 'Café Sol' });
  });

  it('loginByPhone() passes the session user through enrichment', async () => {
    const { controller, authService } = createController();
    authService.enrichSessionUser.mockResolvedValue({ tenantName: 'no-op' });

    const result = await controller.loginByPhone({ phone: '924932128' } as any);

    expect(authService.enrichSessionUser).toHaveBeenCalledOnce();
    expect(result.user).toMatchObject({ tenantName: 'no-op' });
  });
});

describe('AuthController response codes (S2)', () => {
  it('POST /auth/login answers 200 — login creates no representation', () => {
    const code = Reflect.getMetadata(
      HTTP_CODE_METADATA,
      AuthController.prototype.login,
    );
    expect(code).toBe(HttpStatus.OK);
  });

  it('POST /auth/login/phone keeps 200', () => {
    const code = Reflect.getMetadata(
      HTTP_CODE_METADATA,
      AuthController.prototype.loginByPhone,
    );
    expect(code).toBe(HttpStatus.OK);
  });

  it('POST /auth/register keeps 201 — it creates a user', () => {
    const code = Reflect.getMetadata(
      HTTP_CODE_METADATA,
      AuthController.prototype.register,
    );
    expect(code).toBe(HttpStatus.CREATED);
  });
});
