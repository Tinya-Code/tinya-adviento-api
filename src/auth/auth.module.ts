import { Global, Module } from '@nestjs/common';
import { AdminProvisioningService } from './admin-provisioning.service.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { IdentityResolutionService } from './identity-resolution.service.js';
import { SessionService } from './session.service.js';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionService,
    IdentityResolutionService,
    AdminProvisioningService,
  ],
  exports: [
    SessionService,
    IdentityResolutionService,
    AdminProvisioningService,
  ],
})
export class AuthModule {}
