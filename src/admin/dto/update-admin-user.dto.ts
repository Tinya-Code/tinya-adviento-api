import { IsOptional, IsString } from 'class-validator';

/** Partial update of a client account: name and/or phone. Phone is stored digits only. */
export class UpdateAdminUserDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  phone?: string;
}
