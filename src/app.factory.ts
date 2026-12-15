import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';
import { GlobalExceptionFilter } from './common/filters/global-exception/global-exception.filter.js';
import { globalValidationPipe } from './common/validation/global-validation.pipe.js';

/**
 * Builds and configures the NestJS application without binding a port,
 * shared by the local `main.ts` server and the Vercel serverless handler.
 */
export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });

  app.setGlobalPrefix('api/v1');
  app.enableCors();
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalPipes(globalValidationPipe);

  return app;
}
