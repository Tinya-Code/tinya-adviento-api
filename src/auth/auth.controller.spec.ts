import { describe, expect, it, vi } from 'vitest';
import { AuthController } from './auth.controller.js';
import { LoginByPhoneDto } from './dto/login-by-phone.dto.js';

function createController(loginByPhoneImpl?: (phone: string) => unknown) {
  const authService = {
    loginByPhone: vi.fn(async (phone: string) => {
      if (loginByPhoneImpl) return loginByPhoneImpl(phone);
      return { token: 'session-token', user: { id: 'u_c', role: 'usuario' as const } };
    }),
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
