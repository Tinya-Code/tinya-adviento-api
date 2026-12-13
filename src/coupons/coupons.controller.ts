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
import { FirebaseAuthGuard } from '../common/guards/firebase-auth/firebase-auth.guard.js';
import type { FirebaseCaller } from '../common/types/auth.types.js';
import { CouponsService } from './coupons.service.js';

@Controller()
@UseGuards(FirebaseAuthGuard)
export class CouponsController {
  constructor(private readonly couponsService: CouponsService) {}

  @Get('coupons/:code')
  getCoupon(@Param('code') code: string) {
    return this.couponsService.getCouponByCode(code);
  }

  @Get('public/campaigns/:id/coupons')
  getWalletCoupons(
    @Param('id') campaignId: string,
    @CurrentUser() caller: FirebaseCaller,
  ) {
    return this.couponsService.getWalletCoupons(campaignId, caller.uid);
  }

  @Post('coupons/:code/redeem')
  @HttpCode(HttpStatus.OK)
  redeemCoupon(
    @Param('code') code: string,
    @CurrentUser() caller: FirebaseCaller,
  ) {
    return this.couponsService.redeemCoupon(code, caller.uid);
  }
}
