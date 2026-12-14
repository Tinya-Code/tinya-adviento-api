import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  Query,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Roles } from '../common/decorators/roles/roles.decorator.js';
import { AdminExceptionFilter } from '../common/filters/admin-exception/admin-exception.filter.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { SessionAuthGuard } from '../common/guards/session-auth/session-auth.guard.js';
import { RenewedTokenInterceptor } from '../common/interceptors/renewed-token/renewed-token.interceptor.js';
import { AdminUsersService } from './admin-users.service.js';
import { UpdateAdminUserDto } from './dto/update-admin-user.dto.js';

/**
 * Client accounts (`role: 'usuario'`) created through `POST /auth/register`.
 *
 * The optional `tenantId` query param is accepted and ignored: the front's
 * `tenantScopeInterceptor` appends it for `requiresTenant` resources, but
 * clients carry no `tenantId` today.
 *
 * Update and delete are now enabled for clients (users-schema S1 superseded:
 * the user explicitly requested edit and delete on the users resource).
 */
@Controller('admin/users')
@UseFilters(AdminExceptionFilter)
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('admin', 'superadmin')
@UseInterceptors(RenewedTokenInterceptor)
export class AdminUsersController {
  constructor(private readonly usersService: AdminUsersService) {}

  @Get()
  listUsers(@Query('tenantId') _tenantId?: string) {
    return this.usersService.listUsers();
  }

  @Put(':key')
  updateUser(@Param('key') key: string, @Body() dto: UpdateAdminUserDto) {
    return this.usersService.updateUser(key, dto);
  }

  @Delete(':key')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteUser(@Param('key') key: string) {
    return this.usersService.deleteUser(key);
  }
}
