import {
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class CreateDayDto {
  @IsInt()
  @Min(1)
  @Max(31)
  day!: number;

  @IsString()
  tipo!: string;

  @IsOptional()
  @IsString()
  titulo?: string;

  @IsOptional()
  @IsString()
  icono?: string;

  @IsOptional()
  @IsString()
  texto?: string;

  @IsOptional()
  @IsString()
  beneficio?: string;

  @IsOptional()
  @IsObject()
  discount?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  condiciones?: string;

  @IsOptional()
  @IsString()
  vence?: string;

  @IsOptional()
  @IsString()
  url?: string;

  @IsOptional()
  @IsString()
  boton?: string;

  @IsOptional()
  @IsString()
  provider?: string;

  @IsOptional()
  @IsString()
  videoUrl?: string;
}

export class UpdateDayDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  day?: number;

  @IsOptional()
  @IsString()
  tipo?: string;

  @IsOptional()
  @IsString()
  titulo?: string;

  @IsOptional()
  @IsString()
  icono?: string;

  @IsOptional()
  @IsString()
  texto?: string;

  @IsOptional()
  @IsString()
  beneficio?: string;

  @IsOptional()
  @IsObject()
  discount?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  condiciones?: string;

  @IsOptional()
  @IsString()
  vence?: string;

  @IsOptional()
  @IsString()
  url?: string;

  @IsOptional()
  @IsString()
  boton?: string;

  @IsOptional()
  @IsString()
  provider?: string;

  @IsOptional()
  @IsString()
  videoUrl?: string;
}
