import { describe, expect, it, vi } from 'vitest';

import {
  AdminHttpException,
  ConflictException,
  GoneException,
} from '@nestjs/common';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { CouponsService } from '../coupons/coupons.service.js';
import { AdminCouponsService } from './admin-coupons.service.js';

const CODE = 'EN-08-K3F9-7QX2M';
const CAMPAIGN_ID = 'c_1';
const TENANT_ID = 't_1';
const USER_ID = 'u_admin';

function couponDoc(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    code: CODE,
    campaignId: CAMPAIGN_ID,
    tenantId: TENANT_ID,
    day: 8,
    status: 'issued',
    clientId: 'u_1',
    validFrom: '2026-12-08',
    validUntil: '2099-12-31',
    titulo: 'Café',
    beneficio: 'Gratis',
    issuedAt: '2026-12-08T10:00:00Z',
    ...overrides,
  };
}

const CAMPAIGN_DOC = {
  id: CAMPAIGN_ID,
  slug: 'camp_1',
  tenantId: TENANT_ID,
  status: 'live',
  config: {},
};

function createMockFirebase(docData: Record<string, unknown> | undefined) {
  const txUpdate = vi.fn();
  const docRef = {
    id: CODE,
    get: async () => snapshot,
  };
  const snapshot = {
    exists: Boolean(docData),
    data: () => docData,
  };

  const campaignSnap = {
    empty: false,
    docs: [{ data: () => CAMPAIGN_DOC }],
  };

  const query = {
    where: vi.fn(() => query),
    limit: vi.fn(() => query),
    get: vi.fn(() => campaignSnap),
  };

  const firestore = {
    collection: vi.fn((name: string) => {
      if (name === 'campaigns') return query;
      return { doc: () => docRef };
    }),
    runTransaction: async (fn: (tx: any) => Promise<any>) => {
      const tx = {
        get: async () => snapshot,
        update: txUpdate,
      };
      return fn(tx);
    },
  };

  return {
    firebaseService: { firestore } as unknown as FirebaseService,
    txUpdate,
  };
}

function createCouponsServiceMock(impl?: (code: string, by: string) => unknown) {
  return {
    redeemCoupon: vi.fn(async (code: string, by: string) => {
      if (impl) return impl(code, by);
      throw new NotFoundException('Coupon not found');
    }),
  } as unknown as CouponsService;
}

function createService(
  docData: Record<string, unknown> | undefined,
  redeemCouponImpl?: (code: string, by: string) => unknown,
) {
  const { firebaseService, txUpdate } = createMockFirebase(docData);
  const couponsService = createCouponsServiceMock(redeemCouponImpl);
  const service = new AdminCouponsService(firebaseService, couponsService);
  return { service, txUpdate, couponsService };
}

const sessionUser: any = { id: USER_ID, tenantId: TENANT_ID };

describe('AdminCouponsService.updateCouponStatus', () => {
  it('throws 404 when coupon does not exist', async () => {
    const { service } = createService(undefined);
    await expect(
      service.updateCouponStatus(sessionUser, CODE, 'redeemed', TENANT_ID),
    ).rejects.toThrow(AdminHttpException);
  });

  it('throws 404 when coupon belongs to another campaign', async () => {
    const { service } = createService(couponDoc({ campaignId: 'other' }));
    await expect(
      service.updateCouponStatus(sessionUser, CODE, 'redeemed', TENANT_ID),
    ).rejects.toThrow(AdminHttpException);
  });

  it('throws 409 when redeeming an already redeemed coupon', async () => {
    const redeemedAt = '2026-12-09T10:00:00Z';
    const { service } = createService(
      couponDoc({ status: 'redeemed', redeemedAt }),
      () => {
        throw new ConflictException({ redeemedAt });
      },
    );
    await expect(
      service.updateCouponStatus(sessionUser, CODE, 'redeemed', TENANT_ID),
    ).rejects.toThrow(ConflictException);
  });

  it('throws 410 when redeeming an expired coupon', async () => {
    const { service } = createService(
      couponDoc({ status: 'issued', validUntil: '2020-12-31' }),
      () => {
        throw new GoneException({ validUntil: '2020-12-31' });
      },
    );
    await expect(
      service.updateCouponStatus(sessionUser, CODE, 'redeemed', TENANT_ID),
    ).rejects.toThrow(GoneException);
  });

  it('redeems via status update and returns redeemed coupon', async () => {
    const redeemedAt = '2026-12-12T08:00:00Z';
    const { service, couponsService } = createService(
      couponDoc({ status: 'issued' }),
      (code, by) => {
        expect(code).toBe(CODE);
        expect(by).toBe(USER_ID);
        return {
          code,
          campaignId: CAMPAIGN_ID,
          day: 8,
          status: 'redeemed',
          validFrom: '2026-12-08',
          validUntil: '2099-12-31',
          titulo: 'Café',
          beneficio: 'Gratis',
          issuedAt: '2026-12-08T10:00:00Z',
          redeemedAt,
          redeemedBy: by,
        };
      },
    );

    const result = await service.updateCouponStatus(
      sessionUser,
      CODE,
      'redeemed',
      TENANT_ID,
    );
    expect(couponsService.redeemCoupon).toHaveBeenCalledOnce();
    expect(couponsService.redeemCoupon).toHaveBeenCalledWith(CODE, USER_ID, {
      skipOwnerCheck: true,
      expectedCampaignId: CAMPAIGN_ID,
    });
    expect(result.status).toBe('redeemed');
    expect(result.redeemedAt).toBe(redeemedAt);
    expect(result.redeemedBy).toBe(USER_ID);
  });

  it('updates to issued and clears redemption metadata', async () => {
    const { service, txUpdate } = createService(
      couponDoc({
        status: 'redeemed',
        redeemedAt: '2026-12-09T10:00:00Z',
        redeemedBy: 'u_admin',
      }),
    );

    const result = await service.updateCouponStatus(
      sessionUser,
      CODE,
      'issued',
      TENANT_ID,
    );
    expect(txUpdate).toHaveBeenCalledOnce();
    const update = txUpdate.mock.calls[0][1];
    expect(update.status).toBe('issued');
    expect(update.redeemedAt).toBeNull();
    expect(update.redeemedBy).toBeNull();
    expect(result.status).toBe('issued');
  });

  it('redeemCoupon delegates to CouponsService with skipOwnerCheck and resolved campaignId', async () => {
    const redeemedAt = '2026-12-12T08:00:00Z';
    const { service, couponsService } = createService(
      couponDoc({ status: 'issued' }),
      (code, by) => ({
        code,
        campaignId: CAMPAIGN_ID,
        day: 8,
        status: 'redeemed',
        validFrom: '2026-12-08',
        validUntil: '2099-12-31',
        titulo: 'Café',
        beneficio: 'Gratis',
        redeemedAt,
        redeemedBy: by,
      }),
    );

    const result = await service.redeemCoupon(sessionUser, CODE, TENANT_ID);

    expect(couponsService.redeemCoupon).toHaveBeenCalledOnce();
    expect(couponsService.redeemCoupon).toHaveBeenCalledWith(CODE, USER_ID, {
      skipOwnerCheck: true,
      expectedCampaignId: CAMPAIGN_ID,
    });
    expect(result.status).toBe('redeemed');
  });
});
