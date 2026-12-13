import { Module } from '@nestjs/common';
import { AdminDashboardController } from './admin-dashboard.controller.js';
import { AdminDashboardService } from './admin-dashboard.service.js';
import { AdminCampaignController } from './admin-campaign.controller.js';
import { AdminCampaignService } from './admin-campaign.service.js';
import { AdminDaysController } from './admin-days.controller.js';
import { AdminDaysService } from './admin-days.service.js';
import { AdminCouponsController } from './admin-coupons.controller.js';
import { AdminCouponsService } from './admin-coupons.service.js';
import { AdminUsersController } from './admin-users.controller.js';
import { AdminUsersService } from './admin-users.service.js';

@Module({
  controllers: [AdminDashboardController, AdminCampaignController, AdminDaysController, AdminCouponsController, AdminUsersController],
  providers: [AdminDashboardService, AdminCampaignService, AdminDaysService, AdminCouponsService, AdminUsersService]
})
export class AdminModule {}
