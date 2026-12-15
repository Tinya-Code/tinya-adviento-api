import { ValidationPipe } from '@nestjs/common';

/**
 * Global pipe applied to every DTO (`main.ts`), S11c:
 * `whitelist` alone silently strips unknown properties, which hides client
 * contract drift — with `forbidNonWhitelisted` an undeclared property is a
 * 400 instead, so payload mismatches fail loud at the boundary.
 */
export const globalValidationPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
