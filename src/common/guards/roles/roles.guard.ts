import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../../decorators/roles/roles.decorator.js';
import { AdminHttpException } from '../../exceptions/admin-http.exception.js';
import { SessionUser, UserRole } from '../../types/auth.types.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: SessionUser }>();
    const user = request.user;

    if (!user || !requiredRoles.includes(user.role)) {
      throw new AdminHttpException({
        status: HttpStatus.FORBIDDEN,
        message: 'Insufficient permissions',
      });
    }

    return true;
  }
}
