import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { FirebaseCaller, SessionUser } from '../../types/auth.types.js';

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): SessionUser | FirebaseCaller | undefined => {
    const request = ctx.switchToHttp().getRequest();
    return request.user ?? request.firebaseUser;
  },
);
