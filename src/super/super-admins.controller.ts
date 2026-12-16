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
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Roles } from '../common/decorators/roles/roles.decorator.js';
import { AdminExceptionFilter } from '../common/filters/admin-exception/admin-exception.filter.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { SessionAuthGuard } from '../common/guards/session-auth/session-auth.guard.js';
import { RenewedTokenInterceptor } from '../common/interceptors/renewed-token/renewed-token.interceptor.js';
import {
  CreateSuperAdminDto,
  UpdateSuperAdminDto,
} from './dto/super-admin.dto.js';
import { SuperAdminsService } from './super-admins.service.js';

@Controller('super/admins')
@UseFilters(AdminExceptionFilter)
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('superadmin')
@UseInterceptors(RenewedTokenInterceptor)
export class SuperAdminsController {
  constructor(private readonly adminsService: SuperAdminsService) {}

  @Get()
  listAdmins() {
    return this.adminsService.listAdmins();
  }

  @Get(':key')
  getAdmin(@Param('key') key: string) {
    return this.adminsService.getAdmin(key);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  createAdmin(@Body() dto: CreateSuperAdminDto) {
    return this.adminsService.createAdmin(dto);
  }

  @Put(':key')
  updateAdmin(@Param('key') key: string, @Body() dto: UpdateSuperAdminDto) {
    return this.adminsService.updateAdmin(key, dto);
  }

  /** Partial update (S1): same handler as PUT — merge semantics are the contract. */
  @Patch(':key')
  patchAdmin(@Param('key') key: string, @Body() dto: UpdateSuperAdminDto) {
    return this.adminsService.updateAdmin(key, dto);
  }

  @Delete(':key')
  @HttpCode(HttpStatus.NO_CONTENT)
  deactivateAdmin(@Param('key') key: string) {
    return this.adminsService.deactivateAdmin(key);
  }
}
