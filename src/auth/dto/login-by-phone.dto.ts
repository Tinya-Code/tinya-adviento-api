import { IsOptional, IsString, MinLength } from 'class-validator';

/**
 * DTO para el login del cliente por teléfono.
 * Solo teléfono: sin email ni contraseña. Requiere el contexto multitenant
 * (`campaignSlug` o `tenantId`) para resolver al cliente dentro del negocio
 * correcto cuando varios negocios comparten teléfono — sin scope el lookup
 * sería global (adviento-config-cleanup S7; el servicio resuelve "one of
 * required" y responde 400 si falta).
 */
export class LoginByPhoneDto {
  @IsString()
  @MinLength(1)
  phone!: string;

  @IsOptional()
  @IsString()
  campaignSlug?: string;

  @IsOptional()
  @IsString()
  tenantId?: string;
}
