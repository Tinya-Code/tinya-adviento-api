import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user/current-user.decorator.js';
import { SessionAuthGuard } from '../common/guards/session-auth/session-auth.guard.js';
import type { SessionUser } from '../common/types/auth.types.js';
import { CouponsService } from './coupons.service.js';

/**
 * All coupon routes require the API session issued by `POST /auth/login/phone`
 * (SessionAuthGuard): every consumer in the front sits behind `publicAuthGuard`
 * (logged-in clients), and the front has no Firebase identity for clients.
 */
@Controller()
@UseGuards(SessionAuthGuard)
export class CouponsController {
  constructor(private readonly couponsService: CouponsService) {}

  @Get('coupons/:code')
  getCoupon(@Param('code') code: string, @CurrentUser() caller: SessionUser) {
    return this.couponsService.getCouponByCode(code, caller.id);
  }

  @Get('public/campaigns/:id/coupons')
  getWalletCoupons(
    @Param('id') campaignId: string,
    @CurrentUser() caller: SessionUser,
  ) {
    return this.couponsService.getWalletCoupons(campaignId, caller.id);
  }

  @Post('coupons/:code/redeem')
  @HttpCode(HttpStatus.OK)
  redeemCoupon(
    @Param('code') code: string,
    @CurrentUser() caller: SessionUser,
  ) {
    return this.couponsService.redeemCoupon(code, caller.id);
  }
}
