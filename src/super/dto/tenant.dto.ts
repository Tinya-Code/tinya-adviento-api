import { IsOptional, IsString } from 'class-validator';

export class CreateTenantDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  status?: string;
}

export class UpdateTenantDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  status?: string;

  // S3: the record key (`id`) is deliberately NOT declared here. Identity
  // travels in the `:key` path param; the global forbidNonWhitelisted pipe
  // answers 400 to any body that re-sends it (identity-key.rejected probe).
}

/** Query params for `GET /super/tenants` (multitenant-scope S1). */
export class ListTenantsQuery {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  limit?: string;

  @IsOptional()
  @IsString()
  cursor?: string;
}
