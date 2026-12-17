import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';
import { AdminCouponsController } from './admin-coupons.controller.js';
import { AdminCouponsService } from './admin-coupons.service.js';

const CODE = 'EN-08-K3F9-7QX2M';
const KEY = CODE;
const USER_ID = 'u_admin';
const TENANT_ID = 't_1';

function createController() {
  const adminCouponsService = {
    redeemCoupon: vi.fn(),
    updateCouponStatus: vi.fn(),
  } as unknown as AdminCouponsService;
  const controller = new AdminCouponsController(adminCouponsService);
  return { controller, adminCouponsService };
}

const user: any = { id: USER_ID, tenantId: TENANT_ID };

describe('AdminCouponsController', () => {
  describe('POST coupons/:code/redeem', () => {
    it('redeems via adminCouponsService.redeemCoupon with user, code, and tenantId', async () => {
      const { controller, adminCouponsService } = createController();
      const expected = { code: CODE, status: 'redeemed' };
      adminCouponsService.redeemCoupon.mockResolvedValue(expected);

      const result = await controller.redeemCoupon(user, CODE, TENANT_ID);

      expect(adminCouponsService.redeemCoupon).toHaveBeenCalledOnce();
      expect(adminCouponsService.redeemCoupon).toHaveBeenCalledWith(
        user,
        CODE,
        TENANT_ID,
      );
      expect(result).toEqual({ data: expected });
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
      expect(result).toEqual({ data: expected });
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
      expect(result).toEqual({ data: expected });
    });
  });

  describe('PATCH coupons/:key', () => {
    it('maps PATCH to the same path as PUT (S1)', () => {
      const patchMeta = Reflect.getMetadata(
        METHOD_METADATA,
        AdminCouponsController.prototype.patchCouponStatus,
      );
      const patchPath = Reflect.getMetadata(
        PATH_METADATA,
        AdminCouponsController.prototype.patchCouponStatus,
      );
      const putPath = Reflect.getMetadata(
        PATH_METADATA,
        AdminCouponsController.prototype.updateCouponStatus,
      );

      expect(patchMeta).toBe(RequestMethod.PATCH);
      expect(patchPath).toBe(putPath);
    });

    it('delegates to updateCouponStatus like PUT', async () => {
      const { controller, adminCouponsService } = createController();
      const expected = { code: CODE, status: 'redeemed' };
      adminCouponsService.updateCouponStatus.mockResolvedValue(expected);

      const result = await controller.patchCouponStatus(user, KEY, {
        status: 'redeemed',
      } as any, TENANT_ID);

      expect(adminCouponsService.updateCouponStatus).toHaveBeenCalledOnce();
      expect(adminCouponsService.updateCouponStatus).toHaveBeenCalledWith(
        user,
        KEY,
        'redeemed',
        TENANT_ID,
      );
      expect(result).toEqual({ data: expected });
    });
  });
});
