import { describe, expect, it, vi } from 'vitest';
import { AdminCouponsController } from './admin-coupons.controller.js';
import { AdminCouponsService } from './admin-coupons.service.js';
import { CouponsService } from '../coupons/coupons.service.js';

const CODE = 'EN-08-K3F9-7QX2M';
const KEY = CODE;
const USER_ID = 'u_admin';
const TENANT_ID = 't_1';

function createController() {
  const adminCouponsService = {
    updateCouponStatus: vi.fn(),
  } as unknown as AdminCouponsService;
  const couponService = {
    redeemCoupon: vi.fn(),
  } as unknown as CouponsService;
  const controller = new AdminCouponsController(adminCouponsService, couponService);
  return { controller, adminCouponsService, couponService };
}

const user: any = { id: USER_ID, tenantId: TENANT_ID };

describe('AdminCouponsController', () => {
  describe('POST coupons/:code/redeem', () => {
    it('redeems via couponService.redeemCoupon with session user id', async () => {
      const { controller, couponService } = createController();
      const expected = { code: CODE, status: 'redeemed' };
      couponService.redeemCoupon.mockResolvedValue(expected);

      const result = await controller.redeemCoupon(user, CODE);

      expect(couponService.redeemCoupon).toHaveBeenCalledOnce();
      expect(couponService.redeemCoupon).toHaveBeenCalledWith(CODE, USER_ID);
      expect(result).toBe(expected);
    });
  });

  describe('PUT coupons/:key', () => {
    it('updates status to redeemed via adminCouponsService', async () => {
      const { controller, adminCouponsService } = createController();
      const expected = { code: CODE, status: 'redeemed' };
      adminCouponsService.updateCouponStatus.mockResolvedValue(expected);

      const result = await controller.updateCouponStatus(user, KEY, {
        status: 'redeemed',
      } as any, TENANT_ID);

      expect(adminCouponsService.updateCouponStatus).toHaveBeenCalledOnce();
      expect(adminCouponsService.updateCouponStatus).toHaveBeenCalledWith(
        user,
        KEY,
        'redeemed',
        TENANT_ID,
      );
      expect(result).toBe(expected);
    });

    it('updates status to issued via adminCouponsService', async () => {
      const { controller, adminCouponsService } = createController();
      const expected = { code: CODE, status: 'issued' };
      adminCouponsService.updateCouponStatus.mockResolvedValue(expected);

      const result = await controller.updateCouponStatus(user, KEY, {
        status: 'issued',
      } as any, TENANT_ID);

      expect(adminCouponsService.updateCouponStatus).toHaveBeenCalledOnce();
      expect(adminCouponsService.updateCouponStatus).toHaveBeenCalledWith(
        user,
        KEY,
        'issued',
        TENANT_ID,
      );
      expect(result).toBe(expected);
    });
  });
});
