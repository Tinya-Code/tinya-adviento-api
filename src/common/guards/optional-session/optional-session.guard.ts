import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { IdentityResolutionService } from '../../../auth/identity-resolution.service.js';
import { SessionService } from '../../../auth/session.service.js';
import { SessionUser } from '../../types/auth.types.js';

/**
 * S11b — optional session resolution for `GET /public/campaigns/:slug`.
 *
 * The campaign home must load for anonymous visitors, but a logged-in client
 * gets THEIR opened days. Unlike `SessionAuthGuard`, this guard never blocks:
 * absent, malformed, expired, or unresolvable token → the request proceeds
 * anonymous (no 401). A valid token attaches `request.user` exactly like the
 * required guard (including renewed-token propagation).
 */
@Injectable()
export class OptionalSessionGuard implements CanActivate {
  constructor(
    private readonly sessionService: SessionService,
    private readonly identityResolutionService: IdentityResolutionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<
      Request & { user?: SessionUser; sessionToken?: string }
    >();
    const response = http.getResponse<Response>();

    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return true; // anonymous
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return true; // anonymous
    }

    try {
      const validated = await this.sessionService.validateAndMaybeRenew(token);
      if (!validated) {
        return true; // expired/invalid → anonymous, never 401
      }

      const user = await this.identityResolutionService.resolveByUid(
        validated.session.uid,
      );
      if (!user) {
        return true; // unresolvable identity → anonymous
      }

      if (validated.renewedToken) {
        response.locals.renewedToken = validated.renewedToken;
      }
      request.user = user;
      request.sessionToken = validated.renewedToken ?? token;
    } catch {
      return true; // any failure degrades to anonymous
    }

    return true;
  }
}
