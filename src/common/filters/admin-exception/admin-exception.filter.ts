import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AdminHttpException } from '../../exceptions/admin-http.exception.js';
import { isFirebaseConnectionError } from '../../utils/firebase-error.util.js';

@Catch()
export class AdminExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(AdminExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    if (response.headersSent) {
      return;
    }

    if (exception instanceof AdminHttpException) {
      const status = exception.getStatus();
      if (exception.plainUnauthorized) {
        response.status(status).json({
          statusCode: status,
          message: exception.message,
        });
        return;
      }

      response.status(status).json({
        error: {
          status,
          message: exception.message,
          path: request.url,
          ...(exception.code ? { code: exception.code } : {}),
          ...(exception.errors ? { errors: exception.errors } : {}),
        },
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const rawResponse = exception.getResponse();
      const message =
        typeof rawResponse === 'string'
          ? rawResponse
          : typeof rawResponse === 'object' &&
              rawResponse !== null &&
              'message' in rawResponse
            ? Array.isArray((rawResponse as { message: unknown }).message)
              ? (rawResponse as { message: string[] }).message.join(', ')
              : String((rawResponse as { message: unknown }).message)
            : exception.message;

      const errors =
        typeof rawResponse === 'object' &&
        rawResponse !== null &&
        'message' in rawResponse &&
        Array.isArray((rawResponse as { message: unknown }).message)
          ? (rawResponse as { message: unknown[] }).message
          : undefined;

      response.status(status).json({
        error: {
          status,
          message,
          path: request.url,
          ...(errors ? { errors } : {}),
        },
      });
      return;
    }

    if (isFirebaseConnectionError(exception)) {
      const detail =
        exception instanceof Error
          ? exception.message
          : 'Firebase service unavailable';
      this.logger.warn(
        `Firebase unavailable on ${request.method} ${request.url}: ${detail}`,
      );
      response.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        error: {
          status: HttpStatus.SERVICE_UNAVAILABLE,
          message: 'Service temporarily unavailable (Firebase connection error)',
          path: request.url,
        },
      });
      return;
    }

    const status = HttpStatus.INTERNAL_SERVER_ERROR;
    const message =
      exception instanceof Error ? exception.message : 'Internal server error';
    this.logger.error(
      `Unhandled admin error on ${request.method} ${request.url}: ${message}`,
      exception instanceof Error ? exception.stack : undefined,
    );

    response.status(status).json({
      error: {
        status,
        message,
        path: request.url,
      },
    });
  }
}
