import { IsString, MinLength } from 'class-validator';

/**
 * DTO para el login del cliente por teléfono.
 * Solo teléfono: sin email ni contraseña.
 */
export class LoginByPhoneDto {
  @IsString()
  @MinLength(1)
  phone!: string;
}
