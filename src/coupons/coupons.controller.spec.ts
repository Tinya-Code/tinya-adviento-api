import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CouponsController } from './coupons.controller.js';
import { CouponsService } from './coupons.service.js';
import { SessionService } from '../auth/session.service.js';
import { IdentityResolutionService } from '../auth/identity-resolution.service.js';

/**
 * Auth contract of the coupon routes: every route authenticates with the API
 * session token issued by `POST /auth/login/phone` (SessionAuthGuard), not
 * with a Firebase ID token — the front has no Firebase anonymous auth, and
 * all coupon consumers sit behind `publicAuthGuard` (logged-in clients).
 * Mirrors `campaigns.controller.spec.ts`.
 */
describe('CouponsController (auth contract)', () => {
  let app: INestApplication;
  let couponsService: {
    getCouponByCode: ReturnType<typeof vi.fn>;
    getWalletCoupons: ReturnType<typeof vi.fn>;
    redeemCoupon: ReturnType<typeof vi.fn>;
  };
  let sessionService: { validateAndMaybeRenew: ReturnType<typeof vi.fn> };
  let identityService: { resolveByUid: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    couponsService = {
      getCouponByCode: vi.fn().mockResolvedValue({ code: 'CP-01' }),
      getWalletCoupons: vi.fn().mockResolvedValue([{ code: 'CP-01' }]),
      redeemCoupon: vi.fn().mockResolvedValue({ code: 'CP-01', status: 'redeemed' }),
    };
    sessionService = { validateAndMaybeRenew: vi.fn() };
    identityService = { resolveByUid: vi.fn() };

    const moduleRef = await Test.createTestingModule({
      controllers: [CouponsController],
      providers: [
        { provide: CouponsService, useValue: couponsService },
        { provide: SessionService, useValue: sessionService },
        { provide: IdentityResolutionService, useValue: identityService },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  /** A valid client session: token → uid → resolved SessionUser with `id`. */
  const signIn = () => {
    sessionService.validateAndMaybeRenew.mockResolvedValue({
      session: { uid: 'u-9' },
      renewedToken: null,
    });
    identityService.resolveByUid.mockResolvedValue({
      id: 'u-9',
      email: 'ana@example.com',
      name: 'Ana',
      role: 'usuario',
    });
  };

  it('GET /coupons/:code responds 401 without a token', async () => {
    await request(app.getHttpServer()).get('/coupons/CP-01').expect(401);

    expect(couponsService.getCouponByCode).not.toHaveBeenCalled();
  });

  it('GET /coupons/:code accepts the API session token', async () => {
    signIn();

    await request(app.getHttpServer())
      .get('/coupons/CP-01')
      .set('Authorization', 'Bearer session-1')
      .expect(200);

    expect(couponsService.getCouponByCode).toHaveBeenCalledWith('CP-01', 'u-9');
  });

  it('GET /public/campaigns/:id/coupons passes the session identity (caller.id)', async () => {
    signIn();

    await request(app.getHttpServer())
      .get('/public/campaigns/c1/coupons')
      .set('Authorization', 'Bearer session-1')
      .expect(200);

    expect(couponsService.getWalletCoupons).toHaveBeenCalledWith('c1', 'u-9');
  });

  it('POST /coupons/:code/redeem passes the session identity (caller.id)', async () => {
    signIn();

    await request(app.getHttpServer())
      .post('/coupons/CP-01/redeem')
      .set('Authorization', 'Bearer session-1')
      .expect(200);

    expect(couponsService.redeemCoupon).toHaveBeenCalledWith('CP-01', 'u-9');
  });
});
