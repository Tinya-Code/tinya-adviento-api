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

  /**
   * Redundant record key: the admin form re-sends it on update (the
   * `:key` path param is what the service actually uses). Declared so
   * `forbidNonWhitelisted` accepts it instead of failing with 400
   * "property id should not exist"; ignored by the service.
   */
  @IsOptional()
  @IsString()
  id?: string;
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
