import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';
import { GlobalExceptionFilter } from './common/filters/global-exception/global-exception.filter.js';
import { globalValidationPipe } from './common/validation/global-validation.pipe.js';

const hasObserveConfig = Boolean(
  process.env.OBSERVE_APP_KEY && process.env.OBSERVE_APP_SECRET,
);

async function bootstrap() {
  const app = await NestFactory.create(
    AppModule,
    hasObserveConfig ? { instrument: ObserveInstrument } : undefined,
  );

  app.setGlobalPrefix('api/v1');
  app.enableCors({ exposedHeaders: ['X-Renewed-Token'] });
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalPipes(globalValidationPipe);

  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
