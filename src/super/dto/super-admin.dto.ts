import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
} from 'class-validator';
import type { UserRole } from '../../common/types/auth.types.js';

export class CreateSuperAdminDto {
  @IsEmail()
  email!: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  password?: string;

  @IsOptional()
  @IsIn(['admin', 'superadmin'])
  role?: UserRole;

  @IsString()
  tenantId!: string;
}

export class UpdateSuperAdminDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  name?: string;

  /**
   * When present, the admin password is rotated (Firebase Auth + `passwordHash`).
   * Omitted/blank keeps the current password. Never echoed in the response.
   */
  @IsOptional()
  @IsString()
  password?: string;

  @IsOptional()
  @IsIn(['admin', 'superadmin'])
  role?: UserRole;

  @IsOptional()
  @IsString()
  tenantId?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
