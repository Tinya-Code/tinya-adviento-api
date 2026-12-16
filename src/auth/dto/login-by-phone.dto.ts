import { IsOptional, IsString, MinLength } from 'class-validator';

/**
 * DTO para el login del cliente por teléfono.
 * Solo teléfono: sin email ni contraseña. Opcionalmente recibe el contexto
 * multitenant (`campaignSlug` o `tenantId`) para resolver al cliente dentro
 * del negocio correcto cuando varios negocios comparten teléfono.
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
