import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateNested
} from "class-validator";

export const STREAM_KINDS = [
  "self_consumption",
  "energy_arbitrage",
  "export_avoidance",
  "ancillary_service",
  "capacity_payment",
  "utility_contract",
  "backup_value",
  "premium",
  "feed_in_tariff"
] as const;
export type StreamKind = (typeof STREAM_KINDS)[number];
export const STREAM_BASES = ["energy", "power", "fixed"] as const;
export const STREAM_WINDOWS = ["all_day", "morning_peak", "midday", "evening_peak", "night"] as const;

export class ServiceAvailabilityDto {
  @IsNumber() @Min(0) @Max(100) expectedPercent!: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) requiredPercent?: number;
}

/**
 * One revenue stream. `binding` is not accepted from the client: the server
 * decides it from `regulatoryRuleCode`.
 */
export class RevenueStreamDto {
  @IsString() @Matches(/^[a-z0-9][a-z0-9_-]{0,39}$/) id!: string;
  @IsIn(STREAM_KINDS) kind!: StreamKind;
  @IsIn(STREAM_BASES) basis!: (typeof STREAM_BASES)[number];
  @IsOptional() @IsNumber() @Min(0) @Max(100_000_000) annualEnergyKwh?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1000) valuePerKwh?: number;
  @IsOptional() @IsNumber() @Min(0.001) @Max(1_000_000) committedPowerKw?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000) valuePerKwYear?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) annualFixed?: number;
  @IsOptional() @IsIn(STREAM_WINDOWS) window?: (typeof STREAM_WINDOWS)[number];
  /** Power streams only: expected hours of full-power dispatch per year, so their energy counts. */
  @IsOptional() @IsNumber() @Min(0) @Max(8760) expectedDispatchHoursPerYear?: number;
  @IsOptional() @ValidateNested() @Type(() => ServiceAvailabilityDto) serviceAvailability?: ServiceAvailabilityDto;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9-]{2,63}$/) regulatoryRuleCode?: string;
}

export class NetworkChargesDto {
  @IsOptional() @IsNumber() @Min(0) @Max(1000) perKwhCharged?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1000) perKwhDischarged?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) fixedAnnual?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) gridChargingSharePercent?: number;
  @IsOptional() @IsBoolean() chargingEnergyExempt?: boolean;
}

export class BatteryRoiRequestDto {
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) upfrontCost?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) connectionCapex?: number;
  @IsOptional() @IsInt() @Min(1) @Max(30) horizonYears?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(30) discountRatePercent?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(20) annualDegradationPercent?: number;
  @IsOptional() @IsNumber() @Min(1) @Max(1000) maxCyclesPerYear?: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => RevenueStreamDto)
  revenueStreams!: RevenueStreamDto[];
  /** Groups of stream ids of which at most one may count. Shape is checked in the service. */
  @IsOptional() @IsArray() @ArrayMaxSize(12) mutualExclusivity?: unknown[];
  @IsOptional() @ValidateNested() @Type(() => NetworkChargesDto) networkCharges?: NetworkChargesDto;
}
