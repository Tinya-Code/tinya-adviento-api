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
import { AdminExceptionFilter } from '../common/filters/admin-exception/admin-exception.filter.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { SessionAuthGuard } from '../common/guards/session-auth/session-auth.guard.js';
import { RenewedTokenInterceptor } from '../common/interceptors/renewed-token/renewed-token.interceptor.js';
import { CreateTenantDto, ListTenantsQuery, UpdateTenantDto } from './dto/tenant.dto.js';
import { SuperTenantsService } from './super-tenants.service.js';

@Controller('super/tenants')
@UseFilters(AdminExceptionFilter)
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('superadmin')
@UseInterceptors(RenewedTokenInterceptor)
export class SuperTenantsController {
  constructor(private readonly tenantsService: SuperTenantsService) {}

  @Get()
  listTenants(@Query() query: ListTenantsQuery) {
    return this.tenantsService.listTenants({
      search: query.search,
      limit: query.limit ? Number(query.limit) : undefined,
      cursor: query.cursor,
    });
  }

  @Get(':key')
  getTenant(@Param('key') key: string) {
    return this.tenantsService.getTenant(key);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  createTenant(@Body() dto: CreateTenantDto) {
    return this.tenantsService.createTenant(dto);
  }

  @Put(':key')
  updateTenant(@Param('key') key: string, @Body() dto: UpdateTenantDto) {
    return this.tenantsService.updateTenant(key, dto);
  }

  /** Partial update (S1): same handler as PUT — merge semantics are the contract. */
  @Patch(':key')
  patchTenant(@Param('key') key: string, @Body() dto: UpdateTenantDto) {
    return this.tenantsService.updateTenant(key, dto);
  }

  @Delete(':key')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteTenant(@Param('key') key: string) {
    return this.tenantsService.deleteTenant(key);
  }
}
