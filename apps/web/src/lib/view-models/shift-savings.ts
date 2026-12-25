/**
 * What moving loads into solar hours could save. The API sends one day
 * (`selfConsumption.estimatedSavingsIls`); screens show a month of 30 days or
 * twelve of them, so the same saving reads the same everywhere.
 */
export function shiftSavings(dailySavings: number): { monthly: number; yearly: number } {
  const monthly = Math.max(0, dailySavings) * 30;
  return { monthly, yearly: monthly * 12 };
}
