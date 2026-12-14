import type { RuleCategory } from "./dto/regulatory-rules-query.dto";
import type { ApplicabilityThreshold, BindingReason, RuleStatus } from "./rule-binding";

export interface RegulatoryRuleEntity {
  id: string;
  code: string;
  jurisdiction: string;
  category: RuleCategory;
  title: string;
  summary: string | null;
  status: RuleStatus;
  publishedAt: string | null;
  effectiveDate: string | null;
  expiresAt: string | null;
  applicabilityThreshold: ApplicabilityThreshold | null;
  parameters: Record<string, unknown> | null;
  sourceUrl: string;
  lastReviewedAt: string;
  /** In force now (enacted, effective, not expired), before checking a specific asset. */
  inForce: boolean;
  inForceReason: BindingReason;
}
