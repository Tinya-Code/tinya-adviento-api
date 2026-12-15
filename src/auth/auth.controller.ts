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
  @HttpCode(HttpStatus.CREATED)
  login(@Body() dto: LoginDto) {
    return this.authService.loginWithPassword(dto.email, dto.password);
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
    return this.authService.register(dto.name, dto.phone, scopedTenantId);
  }

  @Post('login/phone')
  @HttpCode(HttpStatus.OK)
  loginByPhone(@Body() dto: LoginByPhoneDto) {
    return this.authService.loginByPhone(dto.phone);
  }

  @Post('firebase')
  @HttpCode(HttpStatus.CREATED)
  exchangeFirebase(@Body() dto: FirebaseExchangeDto) {
    return this.authService.exchangeFirebaseToken(dto.idToken);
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
  me(@CurrentUser() user: SessionUser) {
    return { user };
  }
}
