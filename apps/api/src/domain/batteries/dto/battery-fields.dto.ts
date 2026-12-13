import {
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min
} from "class-validator";

export const BATTERY_CHEMISTRIES = ["lfp", "nmc", "nca", "lto", "lead_acid", "sodium_ion", "other"] as const;
export type BatteryChemistry = (typeof BATTERY_CHEMISTRIES)[number];
export const DATA_ACCESS_LEVELS = ["public", "restricted", "private"] as const;
export type DataAccessLevel = (typeof DATA_ACCESS_LEVELS)[number];

/**
 * Optional Battery Passport fields shared by create and update. Every field
 * accepts null on update to clear a stored value.
 */
export class BatteryFieldsDto {
  @IsOptional() @IsString() @MaxLength(80) label?: string | null;
  @IsOptional() @IsString() @MaxLength(120) manufacturer?: string | null;
  @IsOptional() @IsString() @MaxLength(120) model?: string | null;
  @IsOptional() @IsString() @MaxLength(120) serialNumber?: string | null;
  @IsOptional() @IsIn(BATTERY_CHEMISTRIES) chemistry?: BatteryChemistry | null;
  @IsOptional() @IsDateString() manufacturedAt?: string | null;
  @IsOptional() @IsDateString() installedAt?: string | null;
  @IsOptional() @IsNumber() @Min(0.01) @Max(1_000_000) usableCapacityKwh?: number | null;
  @IsOptional() @IsNumber() @Min(1) @Max(100_000) nominalVoltageV?: number | null;
  @IsOptional() @IsNumber() @Min(0.01) @Max(1_000_000) maxChargeKw?: number | null;
  @IsOptional() @IsNumber() @Min(0.01) @Max(1_000_000) maxDischargeKw?: number | null;
  @IsOptional() @IsNumber() @Min(1) @Max(100) roundTripEfficiencyPercent?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(100) stateOfHealthPercent?: number | null;
  @IsOptional() @IsDateString() stateOfHealthMeasuredAt?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) cycleCount?: number | null;
  @IsOptional() @IsString() @MaxLength(60) firmwareVersion?: string | null;
  @IsOptional() @IsNumber() @Min(0) @Max(10_000) carbonFootprintKgCo2ePerKwh?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(100) recycledContentPercent?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(50) warrantyYears?: number | null;
  @IsOptional() @IsNumber() @Min(0.001) @Max(10_000_000) warrantyThroughputMwh?: number | null;
  // Stored and returned only; the server never fetches it.
  @IsOptional() @IsUrl({ protocols: ["https"], require_protocol: true }) @MaxLength(2048) passportUrl?: string | null;
  @IsOptional() @IsIn(DATA_ACCESS_LEVELS) dataAccessLevel?: DataAccessLevel;
  /** { <field>: { source, reliability, observedAt?, note? } }; validated in the service. */
  @IsOptional() @IsObject() provenance?: Record<string, unknown>;
}
