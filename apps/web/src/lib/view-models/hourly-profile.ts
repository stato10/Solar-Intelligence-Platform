export interface HourlyProfile {
  systemSizeKw: number | null; inverter: string | null; importRate: number | null;
  exportRate: number | null; tariffCurrency: string | null; warning: boolean;
}

export function matchingSavedRates(profile: HourlyProfile, currency: string): Record<string, number | null> {
  const matches = profile.tariffCurrency === currency;
  return {importRate: matches ? profile.importRate : null, exportRate: matches ? profile.exportRate : null};
}
