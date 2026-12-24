import { IsDateString, IsInt, IsNumber, IsOptional, IsString, Max, Min } from "class-validator";

export class UpdateTariffDto {
  @IsOptional()
  @IsString()
  siteId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  selfConsumptionRate?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  exportRate?: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsDateString()
  effectiveFrom?: string;

  /** Percent of the production used on site; null returns to the default share. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  selfUsePercent?: number | null;
}
