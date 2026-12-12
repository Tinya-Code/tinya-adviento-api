import { describe, expect, it, vi } from 'vitest';
import { CouponsController } from './coupons.controller.js';
import { CouponsService } from './coupons.service.js';

const CODE = 'EN-08-K3F9-7QX2M';
const UID = 'u_client';

function createController() {
  const couponsService = {
    redeemCoupon: vi.fn(),
  } as unknown as CouponsService;
  const controller = new CouponsController(couponsService);
  return { controller, couponsService };
}

const caller: any = { uid: UID };

describe('CouponsController (client endpoint regression)', () => {
  describe('POST coupons/:code/redeem', () => {
    it('delegates to couponsService.redeemCoupon with firebase caller uid', async () => {
      const { controller, couponsService } = createController();
      const expected = { code: CODE, status: 'redeemed' };
      couponsService.redeemCoupon.mockResolvedValue(expected);

      const result = await controller.redeemCoupon(CODE, caller);

      expect(couponsService.redeemCoupon).toHaveBeenCalledOnce();
      expect(couponsService.redeemCoupon).toHaveBeenCalledWith(CODE, UID);
      expect(result).toBe(expected);
    });
  });
});
