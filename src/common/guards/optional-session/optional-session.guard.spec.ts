import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { OptionalSessionGuard } from './optional-session.guard.js';
import type { SessionService } from '../../../auth/session.service.js';
import type { IdentityResolutionService } from '../../../auth/identity-resolution.service.js';

/**
 * S11b: `GET /public/campaigns/:slug` accepts an OPTIONAL session so the
 * response can include that client's opened days. The guard never blocks:
 * absent, malformed, or expired token → the request proceeds anonymous.
 */
describe('OptionalSessionGuard (S11b)', () => {
  function makeContext(headers: Record<string, string>) {
    const request: {
      headers: Record<string, string>;
      user?: unknown;
      sessionToken?: string;
    } = { headers };
    const response = { locals: {} as Record<string, unknown> };
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as unknown as ExecutionContext;
    return { context, request, response };
  }

  function makeGuard(overrides?: {
    validate?: ReturnType<typeof vi.fn>;
    resolve?: ReturnType<typeof vi.fn>;
  }) {
    const sessionService = {
      validateAndMaybeRenew:
        overrides?.validate ?? vi.fn().mockResolvedValue(null),
    } as unknown as SessionService;
    const identityService = {
      resolveByUid:
        overrides?.resolve ?? vi.fn().mockResolvedValue(undefined),
    } as unknown as IdentityResolutionService;
    return {
      guard: new OptionalSessionGuard(sessionService, identityService),
      sessionService,
      identityService,
    };
  }

  it('passes through anonymous when there is no Authorization header', async () => {
    const { guard } = makeGuard();
    const { context, request } = makeContext({});

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });

  it('passes through anonymous when the token is expired/invalid', async () => {
    const { guard, sessionService } = makeGuard();
    const { context, request } = makeContext({ authorization: 'Bearer stale' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(sessionService.validateAndMaybeRenew).toHaveBeenCalledWith('stale');
    expect(request.user).toBeUndefined();
  });

  it('passes through anonymous when validation throws (never 401)', async () => {
    const { guard } = makeGuard({
      validate: vi.fn().mockRejectedValue(new UnauthorizedException()),
    });
    const { context, request } = makeContext({ authorization: 'Bearer bad' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });

  it('resolves and attaches the caller when the token is valid', async () => {
    const user = { id: 'u-9', email: '', name: 'Ana', role: 'usuario' as const };
    const { guard } = makeGuard({
      validate: vi
        .fn()
        .mockResolvedValue({ session: { uid: 'u-9' }, renewedToken: null }),
      resolve: vi.fn().mockResolvedValue(user),
    });
    const { context, request } = makeContext({ authorization: 'Bearer ok' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual(user);
    expect(request.sessionToken).toBe('ok');
  });

  it('keeps a non-Bearer Authorization header anonymous too', async () => {
    const { guard } = makeGuard();
    const { context, request } = makeContext({ authorization: 'Basic xyz' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });
});
