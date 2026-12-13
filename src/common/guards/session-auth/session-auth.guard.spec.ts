import { ExecutionContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { IdentityResolutionService } from '../../../auth/identity-resolution.service.js';
import type { SessionService } from '../../../auth/session.service.js';
import { AdminHttpException } from '../../exceptions/admin-http.exception.js';
import { SessionAuthGuard } from './session-auth.guard.js';

function makeContext(
  path: string,
  authorization?: string,
): { ctx: ExecutionContext; request: any; response: any } {
  const request: any = {
    path,
    headers: authorization ? { authorization } : {},
  };
  const response: any = { locals: {} };
  const ctx = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;
  return { ctx, request, response };
}

describe('SessionAuthGuard', () => {
  it('throws plainUnauthorized on /admin/** when Authorization header is missing', async () => {
    const guard = new SessionAuthGuard(
      {} as SessionService,
      {} as IdentityResolutionService,
    );
    const { ctx } = makeContext('/api/v1/admin/dashboard');

    await expect(guard.canActivate(ctx)).rejects.toSatisfy(
      (err: AdminHttpException) =>
        err instanceof AdminHttpException &&
        err.plainUnauthorized === true &&
        err.getStatus() === 401,
    );
  });

  it('throws AUTH_EXPIRED when presented session token is invalid/expired', async () => {
    const sessionService = {
      validateAndMaybeRenew: vi.fn().mockResolvedValue(null),
    } as unknown as SessionService;
    const guard = new SessionAuthGuard(
      sessionService,
      {} as IdentityResolutionService,
    );
    const { ctx } = makeContext('/api/v1/admin/dashboard', 'Bearer dead-token');

    await expect(guard.canActivate(ctx)).rejects.toSatisfy(
      (err: AdminHttpException) =>
        err instanceof AdminHttpException &&
        err.plainUnauthorized === false &&
        err.code === 'AUTH_EXPIRED' &&
        err.getStatus() === 401,
    );
  });

  it('attaches user and renewedToken when session is within 15m of expiry', async () => {
    const sessionService = {
      validateAndMaybeRenew: vi.fn().mockResolvedValue({
        session: { uid: 'u_1', role: 'admin', tenantId: 't_1', expiresAt: 999 },
        renewedToken: 'new-token',
      }),
    } as unknown as SessionService;
    const identityService = {
      resolveByUid: vi.fn().mockResolvedValue({
        id: 'u_1',
        email: 'admin@aviento.com',
        name: 'Ana',
        role: 'admin',
        tenantId: 't_1',
      }),
    } as unknown as IdentityResolutionService;

    const guard = new SessionAuthGuard(sessionService, identityService);
    const { ctx, request, response } = makeContext(
      '/api/v1/admin/dashboard',
      'Bearer old-token',
    );

    const allowed = await guard.canActivate(ctx);
    expect(allowed).toBe(true);
    expect(request.user.role).toBe('admin');
    expect(response.locals.renewedToken).toBe('new-token');
  });
});
