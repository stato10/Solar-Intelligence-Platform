/**
 * What-if simulator: adds up monthly gains worked out elsewhere (the engine's
 * shifting value and cleaning's share of the leakage). It holds no prices and no
 * battery figure: those need the owner's quote, in Upgrade Studio (ADR-0019).
 */
export type WhatIfToggle = "cleaning" | "automation";

export interface WhatIfGains {
  cleaning: number;
  automation: number;
}

export function whatIfMonthlyGain(gains: WhatIfGains, on: Record<WhatIfToggle, boolean>): number {
  return (on.cleaning ? Math.max(0, gains.cleaning) : 0) + (on.automation ? Math.max(0, gains.automation) : 0);
}
