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
import { OptionalSessionGuard } from '../common/guards/optional-session/optional-session.guard.js';
import { SessionAuthGuard } from '../common/guards/session-auth/session-auth.guard.js';
import type { SessionUser } from '../common/types/auth.types.js';
import { CampaignsService } from './campaigns.service.js';

/**
 * Public campaign routes.
 *
 * - `GET /public/campaigns/:slug` uses OptionalSessionGuard (S11b): the
 *   campaign home loads anonymously, but a valid session token resolves the
 *   caller so the response carries THAT client's `openedDays`. Invalid or
 *   absent token degrades to anonymous (never 401).
 * - `POST /campaigns/:id/days/:n/open` authenticates with the API session
 *   token issued by `POST /auth/login/phone` (SessionAuthGuard). A class-level
 *   FirebaseAuthGuard used to protect both routes and rejected every client
 *   with 401: the front has no Firebase anonymous auth (signUp is disabled).
 */
@Controller()
export class CampaignsController {
  constructor(private readonly campaignsService: CampaignsService) {}

  @Get('public/campaigns')
  listLiveCampaigns() {
    return this.campaignsService.listLiveCampaigns();
  }

  @Get('public/campaigns/:slug')
  @UseGuards(OptionalSessionGuard)
  getPublicCampaign(
    @Param('slug') slug: string,
    @CurrentUser() user?: SessionUser,
  ) {
    return this.campaignsService.getPublicCampaignBySlug(slug, user?.id);
  }

  @Post('campaigns/:id/days/:n/open')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(SessionAuthGuard)
  openDay(
    @Param('id') id: string,
    @Param('n') n: string,
    @CurrentUser() caller: SessionUser,
  ) {
    return this.campaignsService.openDay(id, n, caller);
  }
}
