import { Module } from '@nestjs/common';
import { SuperTenantsController } from './super-tenants.controller.js';
import { SuperTenantsService } from './super-tenants.service.js';
import { SuperAdminsController } from './super-admins.controller.js';
import { SuperAdminsService } from './super-admins.service.js';

@Module({
  controllers: [SuperTenantsController, SuperAdminsController],
  providers: [SuperTenantsService, SuperAdminsService],
  exports: [SuperTenantsService],
})
export class SuperModule {}
