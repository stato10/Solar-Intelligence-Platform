export interface SiteEntity {
  id: string;
  userId: string;
  siteName: string;
  address: string;
  latitude: number;
  longitude: number;
  timezone: string;
  /** ISO 3166-1 alpha-2, resolved on the server; null until resolved. */
  countryCode: string | null;
  createdAt: string;
}
