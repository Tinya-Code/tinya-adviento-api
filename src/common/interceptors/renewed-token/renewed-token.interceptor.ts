import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { Observable, map } from 'rxjs';

@Injectable()
export class RenewedTokenInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const response = context.switchToHttp().getResponse<Response>();

    return next.handle().pipe(
      map((body: unknown) => {
        const renewedToken = response.locals?.renewedToken as string | undefined;
        if (!renewedToken) {
          return body;
        }

        response.setHeader?.('X-Renewed-Token', renewedToken);

        if (
          body !== null &&
          typeof body === 'object' &&
          !Array.isArray(body)
        ) {
          const record = body as Record<string, unknown>;
          const existingMeta =
            record.meta && typeof record.meta === 'object'
              ? (record.meta as Record<string, unknown>)
              : {};
          return {
            ...record,
            meta: {
              ...existingMeta,
              renewedToken,
            },
          };
        }

        return body;
      }),
    );
  }
}
