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
import { Roles } from '../common/decorators/roles/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user/current-user.decorator.js';
import { AdminExceptionFilter } from '../common/filters/admin-exception/admin-exception.filter.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { SessionAuthGuard } from '../common/guards/session-auth/session-auth.guard.js';
import { RenewedTokenInterceptor } from '../common/interceptors/renewed-token/renewed-token.interceptor.js';
import type { SessionUser } from '../common/types/auth.types.js';
import { envelopeItem } from '../common/envelope/envelope.js';
import { AdminUsersService } from './admin-users.service.js';
import { UpdateAdminUserDto } from './dto/update-admin-user.dto.js';

/**
 * Client accounts (`role: 'usuario'`) created through `POST /auth/register`.
 *
 * Tenant scoping (S4): a normal admin is constrained to their session
 * tenant; a superadmin may scope explicitly via `?tenantId=` (the front's
 * `tenantScopeInterceptor` appends it) or list all when omitted.
 *
 * Update and delete are now enabled for clients (users-schema S1 superseded:
 * the user explicitly requested edit and delete on the users resource), and
 * both enforce the same tenant ownership as the list.
 */
@Controller('admin/users')
@UseFilters(AdminExceptionFilter)
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('admin', 'superadmin')
@UseInterceptors(RenewedTokenInterceptor)
export class AdminUsersController {
  constructor(private readonly usersService: AdminUsersService) {}

  @Get()
  listUsers(
    @CurrentUser() user: SessionUser,
    @Query('tenantId') tenantId?: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.usersService.listUsers(user, tenantId, {
      limit: limit ? Number(limit) : undefined,
      cursor,
    });
  }

  @Get(':key')
  async getUser(
    @Param('key') key: string,
    @CurrentUser() user: SessionUser,
    @Query('tenantId') tenantId?: string,
  ) {
    return envelopeItem(await this.usersService.getUser(key, user, tenantId));
  }

  @Put(':key')
  async updateUser(
    @Param('key') key: string,
    @Body() dto: UpdateAdminUserDto,
    @CurrentUser() user: SessionUser,
    @Query('tenantId') tenantId?: string,
  ) {
    return envelopeItem(await this.usersService.updateUser(key, dto, user, tenantId));
  }

  /** Partial update (S1): same handler as PUT — merge semantics are the contract. */
  @Patch(':key')
  async patchUser(
    @Param('key') key: string,
    @Body() dto: UpdateAdminUserDto,
    @CurrentUser() user: SessionUser,
    @Query('tenantId') tenantId?: string,
  ) {
    return envelopeItem(await this.usersService.updateUser(key, dto, user, tenantId));
  }

  @Delete(':key')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteUser(
    @Param('key') key: string,
    @CurrentUser() user: SessionUser,
    @Query('tenantId') tenantId?: string,
  ) {
    return this.usersService.deleteUser(key, user, tenantId);
  }

  /** S8 permanent delete: Firestore document only (no Auth identity exists for client users). */
  @Post(':key/actions/destroy')
  @HttpCode(HttpStatus.NO_CONTENT)
  destroyUser(
    @Param('key') key: string,
    @CurrentUser() user: SessionUser,
    @Query('tenantId') tenantId?: string,
  ) {
    return this.usersService.destroyUser(key, user, tenantId);
  }
}
