import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import type { CampaignDocument } from '../common/types/campaign.types.js';
import { envelopeItem } from '../common/envelope/envelope.js';
import {
  AdminCampaignService,
  type UpdateCurrentCampaignBody,
} from './admin-campaign.service.js';

@Controller('admin/campaigns/current')
@UseFilters(AdminExceptionFilter)
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('admin', 'superadmin')
@UseInterceptors(RenewedTokenInterceptor)
export class AdminCampaignController {
  constructor(private readonly campaignService: AdminCampaignService) {}

  private toAdminPayload(campaign: CampaignDocument) {
    return {
      id: campaign.id,
      ...(campaign.config ?? {}),
      status: campaign.status ?? 'draft',
      slug: campaign.slug,
    };
  }

  @Get()
  async getCurrent(
    @CurrentUser() user: SessionUser,
    @Query('tenantId') tenantId?: string,
  ) {
    return envelopeItem(
      this.toAdminPayload(
        await this.campaignService.getCurrentCampaign(user, tenantId),
      ),
    );
  }

  @Put()
  async updateCurrent(
    @CurrentUser() user: SessionUser,
    @Body() body: UpdateCurrentCampaignBody,
    @Query('tenantId') tenantId?: string,
  ) {
    return envelopeItem(
      this.toAdminPayload(
        await this.campaignService.updateCurrentCampaign(user, body, tenantId),
      ),
    );
  }

  /**
   * Partial update (S1): same handler as PUT — the merge semantics are the
   * contract. PUT stays during the front/API deploy transition and is
   * deprecated in docs/rest-contract.md.
   */
  @Patch()
  async patchCurrent(
    @CurrentUser() user: SessionUser,
    @Body() body: UpdateCurrentCampaignBody,
    @Query('tenantId') tenantId?: string,
  ) {
    return envelopeItem(
      this.toAdminPayload(
        await this.campaignService.updateCurrentCampaign(user, body, tenantId),
      ),
    );
  }

  @Post('apply-deadline')
  @HttpCode(HttpStatus.OK)
  applyDeadline(
    @CurrentUser() user: SessionUser,
    @Query('tenantId') tenantId?: string,
  ) {
    return this.campaignService.applyDeadline(user, tenantId);
  }
}
