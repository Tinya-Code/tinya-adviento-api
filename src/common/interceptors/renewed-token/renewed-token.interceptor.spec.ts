import { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { RenewedTokenInterceptor } from './renewed-token.interceptor.js';

function makeExecutionContext(renewedToken?: string) {
  const setHeader = vi.fn();
  const response = {
    locals: renewedToken ? { renewedToken } : {},
    setHeader,
  };
  const ctx = {
    switchToHttp: () => ({
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;
  return { ctx, setHeader };
}

describe('RenewedTokenInterceptor', () => {
  const interceptor = new RenewedTokenInterceptor();

  it('sets X-Renewed-Token header and meta.renewedToken on object bodies', async () => {
    const { ctx, setHeader } = makeExecutionContext('tok-new');
    const next: CallHandler = { handle: () => of({ ok: true, meta: { count: 1 } }) };

    const result = await lastValueFrom(interceptor.intercept(ctx, next));

    expect(setHeader).toHaveBeenCalledWith('X-Renewed-Token', 'tok-new');
    expect(result).toEqual({
      ok: true,
      meta: { count: 1, renewedToken: 'tok-new' },
    });
  });

  it('sets X-Renewed-Token header and leaves array bodies intact', async () => {
    const { ctx, setHeader } = makeExecutionContext('tok-new');
    const next: CallHandler = { handle: () => of([{ code: 'A' }]) };

    const result = await lastValueFrom(interceptor.intercept(ctx, next));

    expect(setHeader).toHaveBeenCalledWith('X-Renewed-Token', 'tok-new');
    expect(result).toEqual([{ code: 'A' }]);
  });

  it('does not set header or modify body when no renewedToken is present', async () => {
    const { ctx, setHeader } = makeExecutionContext();
    const payload = { ok: true };
    const next: CallHandler = { handle: () => of(payload) };

    const result = await lastValueFrom(interceptor.intercept(ctx, next));

    expect(setHeader).not.toHaveBeenCalled();
    expect(result).toBe(payload);
  });
});
