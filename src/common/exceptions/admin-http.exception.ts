import { HttpException, HttpStatus } from '@nestjs/common';
import { AuthErrorCode } from '../types/auth.types.js';

export interface AdminErrorOptions {
  message: string;
  status?: HttpStatus;
  code?: AuthErrorCode;
  errors?: unknown;
  plainUnauthorized?: boolean;
}

export class AdminHttpException extends HttpException {
  readonly code?: AuthErrorCode;
  readonly errors?: unknown;
  readonly plainUnauthorized: boolean;

  constructor(options: AdminErrorOptions) {
    const status = options.status ?? HttpStatus.BAD_REQUEST;
    super(options.message, status);
    this.code = options.code;
    this.errors = options.errors;
    this.plainUnauthorized = Boolean(options.plainUnauthorized);
  }
}
