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
import { SessionAuthGuard } from '../common/guards/session-auth/session-auth.guard.js';
import type { SessionUser } from '../common/types/auth.types.js';
import { CampaignsService } from './campaigns.service.js';

/**
 * Public campaign routes.
 *
 * - `GET /public/campaigns/:slug` has NO guard: the campaign home must load
 *   without any identity (the front never sends a token for it).
 * - `POST /campaigns/:id/days/:n/open` authenticates with the API session
 *   token issued by `POST /auth/login/phone` (SessionAuthGuard). A class-level
 *   FirebaseAuthGuard used to protect both routes and rejected every client
 *   with 401: the front has no Firebase anonymous auth (signUp is disabled).
 */
@Controller()
export class CampaignsController {
  constructor(private readonly campaignsService: CampaignsService) {}

  @Get('public/campaigns/:slug')
  getPublicCampaign(@Param('slug') slug: string) {
    return this.campaignsService.getPublicCampaignBySlug(slug);
  }

  @Post('campaigns/:id/days/:n/open')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(SessionAuthGuard)
  openDay(
    @Param('id') id: string,
    @Param('n') n: string,
    @CurrentUser() caller: SessionUser,
  ) {
    return this.campaignsService.openDay(id, n, caller.id);
  }
}
