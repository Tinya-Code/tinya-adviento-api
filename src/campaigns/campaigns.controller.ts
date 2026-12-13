import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user/current-user.decorator.js';
import { FirebaseAuthGuard } from '../common/guards/firebase-auth/firebase-auth.guard.js';
import type { FirebaseCaller } from '../common/types/auth.types.js';
import { CampaignsService } from './campaigns.service.js';

@Controller()
@UseGuards(FirebaseAuthGuard)
export class CampaignsController {
  constructor(private readonly campaignsService: CampaignsService) {}

  @Get('public/campaigns/:slug')
  getPublicCampaign(
    @Param('slug') slug: string,
    @CurrentUser() caller: FirebaseCaller,
  ) {
    return this.campaignsService.getPublicCampaignBySlug(slug, caller.uid);
  }

  @Post('campaigns/:id/days/:n/open')
  @HttpCode(HttpStatus.CREATED)
  openDay(
    @Param('id') id: string,
    @Param('n') n: string,
    @CurrentUser() caller: FirebaseCaller,
  ) {
    return this.campaignsService.openDay(id, n, caller.uid);
  }
}
