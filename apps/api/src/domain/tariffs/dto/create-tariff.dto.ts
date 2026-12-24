import { IsDateString, IsInt, IsNumber, IsOptional, IsString, Max, Min } from "class-validator";

export class CreateTariffDto {
  @IsString()
  siteId!: string;

  @IsNumber()
  @Min(0)
  selfConsumptionRate!: number;

  @IsNumber()
  @Min(0)
  exportRate!: number;

  @IsString()
  currency!: string;

  @IsDateString()
  effectiveFrom!: string;

  /** Percent of the production used on site; null returns to the default share. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  selfUsePercent?: number | null;
}
