import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";

export class HourlyBatteryDto {
  @IsString() @MaxLength(80000) csvText!: string;
  @IsIn(["measured", "synthetic"]) dataKind!: string;
  @IsArray() @ArrayMinSize(3) @ArrayMaxSize(3) @IsNumber({}, { each: true }) @Min(0, { each: true }) @Max(1000, { each: true }) capacitiesKwh!: number[];
  @IsNumber() @Min(0) @Max(1000) chargePowerKw!: number;
  @IsNumber() @Min(0) @Max(1000) dischargePowerKw!: number;
  @IsNumber() @Min(0) @Max(100) reservePercent!: number;
  @IsNumber() @Min(0.001) @Max(100) efficiencyPercent!: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1000) exportLimitKw?: number | null;
  @IsNumber() @Min(0) @Max(1000) importRate!: number;
  @IsNumber() @Min(0) @Max(1000) exportRate!: number;
}
