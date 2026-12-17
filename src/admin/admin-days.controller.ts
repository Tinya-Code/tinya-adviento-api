import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user/current-user.decorator.js';
import { Roles } from '../common/decorators/roles/roles.decorator.js';
import { AdminExceptionFilter } from '../common/filters/admin-exception/admin-exception.filter.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { SessionAuthGuard } from '../common/guards/session-auth/session-auth.guard.js';
import { RenewedTokenInterceptor } from '../common/interceptors/renewed-token/renewed-token.interceptor.js';
import type { SessionUser } from '../common/types/auth.types.js';
import { envelopeItem } from '../common/envelope/envelope.js';
import { AdminDaysService } from './admin-days.service.js';
import { CreateDayDto, UpdateDayDto } from './dto/day-content.dto.js';

@Controller('admin/campaigns/current/days')
@UseFilters(AdminExceptionFilter)
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('admin', 'superadmin')
@UseInterceptors(RenewedTokenInterceptor)
export class AdminDaysController {
  constructor(private readonly daysService: AdminDaysService) {}

  @Get()
  listDays(
    @CurrentUser() user: SessionUser,
    @Query('tenantId') tenantId?: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.daysService.listDays(user, tenantId, {
      limit: limit ? Number(limit) : undefined,
      cursor,
    });
  }

  @Get(':key')
  async getDay(
    @CurrentUser() user: SessionUser,
    @Param('key') key: string,
    @Query('tenantId') tenantId?: string,
  ) {
    return envelopeItem(await this.daysService.getDay(user, key, tenantId));
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createDay(
    @CurrentUser() user: SessionUser,
    @Body() dto: CreateDayDto,
    @Query('tenantId') tenantId?: string,
  ) {
    return envelopeItem(await this.daysService.createDay(user, dto, tenantId));
  }

  @Put(':key')
  async updateDay(
    @CurrentUser() user: SessionUser,
    @Param('key') key: string,
    @Body() dto: UpdateDayDto,
    @Query('tenantId') tenantId?: string,
  ) {
    return envelopeItem(await this.daysService.updateDay(user, key, dto, tenantId));
  }

  /** Partial update (S1): same handler as PUT — merge semantics are the contract. */
  @Patch(':key')
  async patchDay(
    @CurrentUser() user: SessionUser,
    @Param('key') key: string,
    @Body() dto: UpdateDayDto,
    @Query('tenantId') tenantId?: string,
  ) {
    return envelopeItem(await this.daysService.updateDay(user, key, dto, tenantId));
  }

  @Delete(':key')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteDay(
    @CurrentUser() user: SessionUser,
    @Param('key') key: string,
    @Query('tenantId') tenantId?: string,
  ) {
    return this.daysService.deleteDay(user, key, tenantId);
  }
}
