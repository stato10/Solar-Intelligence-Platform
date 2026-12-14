import { Transform, Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from "class-validator";
import { RULE_STATUSES, type RuleStatus } from "../rule-binding";

export const RULE_CATEGORIES = [
  "premium",
  "feed_in_tariff",
  "storage_obligation",
  "grid_connection",
  "network_charge",
  "revenue_stacking",
  "export_limit",
  "product_compliance"
] as const;
export type RuleCategory = (typeof RULE_CATEGORIES)[number];

export class RegulatoryRulesQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.toUpperCase() : value))
  @Matches(/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/)
  jurisdiction?: string;
  @IsOptional() @IsIn(RULE_CATEGORIES) category?: RuleCategory;
  @IsOptional() @IsIn(RULE_STATUSES) status?: RuleStatus;
}
