import { IsString, MinLength } from 'class-validator';

/**
 * DTO para el registro de usuarios por el admin.
 * Solo nombre y teléfono, sin email ni contraseña.
 */
export class RegisterDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsString()
  @MinLength(1)
  phone!: string;
}
