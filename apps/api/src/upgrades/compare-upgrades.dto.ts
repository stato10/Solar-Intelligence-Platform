import { IsNumber, IsOptional, Max, Min, ValidateIf } from "class-validator";

export class CompareUpgradesDto {
  @ValidateIf((_, value) => value !== undefined) @IsNumber() @Min(0) @Max(100) batteryReservePercent?: number;
  @ValidateIf((_, value) => value !== undefined) @IsNumber() @Min(0) @Max(20) batteryDegradationPercent?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(2_000_000) annualExportCapKwh?: number | null;
  @ValidateIf((_, value) => value !== undefined) @IsNumber() @Min(0.001) @Max(1000) smallerBatteryKwh?: number;
  @ValidateIf((_, value) => value !== undefined) @IsNumber() @Min(0.001) @Max(1000) largerBatteryKwh?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) smallerBatteryCost?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) largerBatteryCost?: number | null;
  @IsNumber() @Min(0.001) @Max(1000) systemSizeKw!: number;
  @IsNumber() @Min(0) @Max(2_000_000) annualProductionKwh!: number;
  @IsNumber() @Min(0) @Max(2_000_000) annualConsumptionKwh!: number;
  @IsNumber() @Min(0) @Max(100) selfConsumptionPercent!: number;
  @IsNumber() @Min(0) @Max(1000) importRate!: number;
  @IsNumber() @Min(0) @Max(1000) exportRate!: number;
  @IsNumber() @Min(0) @Max(2_000_000) shiftableKwh!: number;
  @IsNumber() @Min(0) @Max(1000) batteryKwh!: number;
  @IsNumber() @Min(0.001) @Max(100) batteryEfficiencyPercent!: number;
  @IsNumber() @Min(0) @Max(100) batteryCyclesPercent!: number;
  @IsNumber() @Min(0) @Max(1000) expansionKw!: number;
  @IsNumber() @Min(0) @Max(100) expansionSelfUsePercent!: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) optimizationCost?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) batteryCost?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) expansionCost?: number | null;
}
