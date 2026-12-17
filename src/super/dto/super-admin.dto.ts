import {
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

  // S3: the record key (`uid`) is deliberately NOT declared here. Identity
  // travels in the `:key` path param; the global forbidNonWhitelisted pipe
  // answers 400 to any body that re-sends it (identity-key.rejected probe).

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
  @IsIn(['active', 'suspended'])
  status?: 'active' | 'suspended';
}
