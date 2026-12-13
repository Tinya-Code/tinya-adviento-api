import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { IdentityResolutionService } from '../../../auth/identity-resolution.service.js';
import { SessionService } from '../../../auth/session.service.js';
import { AdminHttpException } from '../../exceptions/admin-http.exception.js';
import { SessionUser } from '../../types/auth.types.js';

@Injectable()
export class SessionAuthGuard implements CanActivate {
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
    if (!authHeader) {
      // Bootstrap contract: /admin/** without Authorization must return a plain 401 (no { error } envelope)
      const isAdminBootstrapRoute = request.path.includes('/admin/');
      throw new AdminHttpException({
        status: HttpStatus.UNAUTHORIZED,
        message: 'Unauthorized',
        code: isAdminBootstrapRoute ? undefined : 'AUTH_REQUIRED',
        plainUnauthorized: isAdminBootstrapRoute,
      });
    }

    if (!authHeader.startsWith('Bearer ')) {
      throw new AdminHttpException({
        status: HttpStatus.UNAUTHORIZED,
        message: 'Invalid session token',
        code: 'AUTH_INVALID',
      });
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new AdminHttpException({
        status: HttpStatus.UNAUTHORIZED,
        message: 'Invalid session token',
        code: 'AUTH_INVALID',
      });
    }

    const validated = await this.sessionService.validateAndMaybeRenew(token);
    if (!validated) {
      throw new AdminHttpException({
        status: HttpStatus.UNAUTHORIZED,
        message: 'Session expired',
        code: 'AUTH_EXPIRED',
      });
    }

    const user = await this.identityResolutionService.resolveByUid(
      validated.session.uid,
    );

    if (validated.renewedToken) {
      response.locals.renewedToken = validated.renewedToken;
    }

    request.user = user;
    request.sessionToken = validated.renewedToken ?? token;
    return true;
  }
}
