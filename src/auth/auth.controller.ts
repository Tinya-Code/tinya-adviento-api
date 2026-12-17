import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user/current-user.decorator.js';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { Roles } from '../common/decorators/roles/roles.decorator.js';
import { AdminExceptionFilter } from '../common/filters/admin-exception/admin-exception.filter.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { SessionAuthGuard } from '../common/guards/session-auth/session-auth.guard.js';
import { RenewedTokenInterceptor } from '../common/interceptors/renewed-token/renewed-token.interceptor.js';
import type { SessionUser } from '../common/types/auth.types.js';
import { AuthService } from './auth.service.js';
import { FirebaseExchangeDto } from './dto/firebase-exchange.dto.js';
import { LoginByPhoneDto } from './dto/login-by-phone.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';

@Controller('auth')
@UseFilters(AdminExceptionFilter)
@UseInterceptors(RenewedTokenInterceptor)
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  // 200, not 201: login creates no resource representation (S2).
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDto) {
    const res = await this.authService.loginWithPassword(dto.email, dto.password);
    return { ...res, user: await this.authService.enrichSessionUser(res.user) };
  }

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles('admin', 'superadmin')
  register(
    @Body() dto: RegisterDto,
    @CurrentUser() user: SessionUser,
    @Query('tenantId') tenantId?: string,
  ) {
    // Session tenant wins for a normal admin (a spoofed query is ignored);
    // a superadmin may target a tenant explicitly (S1, S4).
    const scopedTenantId =
      user.role === 'superadmin' ? tenantId : user.tenantId;
    if (!scopedTenantId) {
      throw new AdminHttpException({
        status: HttpStatus.BAD_REQUEST,
        message: 'tenantId is required',
      });
    }
    return this.authService.register(dto.name, dto.phone, scopedTenantId);
  }

  @Post('login/phone')
  @HttpCode(HttpStatus.OK)
  async loginByPhone(@Body() dto: LoginByPhoneDto) {
    const res = await this.authService.loginByPhone(dto.phone, {
      campaignSlug: dto.campaignSlug,
      tenantId: dto.tenantId,
    });
    return { ...res, user: await this.authService.enrichSessionUser(res.user) };
  }

  @Post('firebase')
  @HttpCode(HttpStatus.CREATED)
  async exchangeFirebase(@Body() dto: FirebaseExchangeDto) {
    const res = await this.authService.exchangeFirebaseToken(dto.idToken);
    return { ...res, user: await this.authService.enrichSessionUser(res.user) };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request) {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : undefined;
    await this.authService.logout(token);
    return { ok: true };
  }

  @Get('me')
  @UseGuards(SessionAuthGuard)
  async me(@CurrentUser() user: SessionUser) {
    return { user: await this.authService.enrichSessionUser(user) };
  }

  @Post('sessions/cleanup')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles('superadmin')
  cleanupExpiredSessions() {
    return this.authService.cleanupExpiredSessions();
  }
}
