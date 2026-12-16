import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user/current-user.decorator.js';
import { Roles } from '../common/decorators/roles/roles.decorator.js';
import { AdminExceptionFilter } from '../common/filters/admin-exception/admin-exception.filter.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { SessionAuthGuard } from '../common/guards/session-auth/session-auth.guard.js';
import { RenewedTokenInterceptor } from '../common/interceptors/renewed-token/renewed-token.interceptor.js';
import type { SessionUser } from '../common/types/auth.types.js';
import { AdminCouponsService } from './admin-coupons.service.js';
import { UpdateCouponStatusDto } from './dto/update-coupon-status.dto.js';

@Controller('admin/campaigns/current')
@UseFilters(AdminExceptionFilter)
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('admin', 'superadmin')
@UseInterceptors(RenewedTokenInterceptor)
export class AdminCouponsController {
  constructor(private readonly couponsService: AdminCouponsService) {}

  @Get('coupons')
  listCoupons(
    @CurrentUser() user: SessionUser,
    @Query('tenantId') tenantId?: string,
  ) {
    return this.couponsService.listCoupons(user, tenantId);
  }

  @Get('coupons/:key')
  getCoupon(
    @CurrentUser() user: SessionUser,
    @Param('key') key: string,
    @Query('tenantId') tenantId?: string,
  ) {
    return this.couponsService.getCoupon(user, key, tenantId);
  }

  @Get('redemptions.csv')
  async exportRedemptionsCsv(
    @CurrentUser() user: SessionUser,
    @Res() res: Response,
    @Query('tenantId') tenantId?: string,
  ) {
    const csv = await this.couponsService.exportRedemptionsCsv(user, tenantId);
    // Wire format: JSON-encoded string because the admin engine requests responseType: 'json'
    res.status(HttpStatus.OK).json(csv);
  }

  @Get('redemptions')
  listRedemptions(
    @CurrentUser() user: SessionUser,
    @Query('tenantId') tenantId?: string,
  ) {
    return this.couponsService.listRedemptions(user, tenantId);
  }

  @Get('redemptions/:key')
  getRedemption(
    @CurrentUser() user: SessionUser,
    @Param('key') key: string,
    @Query('tenantId') tenantId?: string,
  ) {
    return this.couponsService.getRedemption(user, key, tenantId);
  }

  @Post('coupons/:code/redeem')
  @HttpCode(HttpStatus.OK)
  redeemCoupon(
    @CurrentUser() user: SessionUser,
    @Param('code') code: string,
    @Query('tenantId') tenantId?: string,
  ) {
    return this.couponsService.redeemCoupon(user, code, tenantId);
  }

  @Put('coupons/:key')
  updateCouponStatus(
    @CurrentUser() user: SessionUser,
    @Param('key') key: string,
    @Body() dto: UpdateCouponStatusDto,
    @Query('tenantId') tenantId?: string,
  ) {
    return this.couponsService.updateCouponStatus(user, key, dto.status, tenantId);
  }

  /** Partial update (S1): same handler as PUT — merge semantics are the contract. */
  @Patch('coupons/:key')
  patchCouponStatus(
    @CurrentUser() user: SessionUser,
    @Param('key') key: string,
    @Body() dto: UpdateCouponStatusDto,
    @Query('tenantId') tenantId?: string,
  ) {
    return this.couponsService.updateCouponStatus(user, key, dto.status, tenantId);
  }
}
