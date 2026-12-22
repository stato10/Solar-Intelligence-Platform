/** `GET /notifications/settings` (ADR-0015). Belongs to the account, not to a site. */
export interface NotificationSettings {
  email: string;
  /** False when the server has no email configured. */
  emailAvailable: boolean;
  emailVerified: boolean;
  /** A code was sent and can still be entered. */
  codePending: boolean;
  emailAlerts: boolean;
  quietHoursEnabled: boolean;
  /** HH:MM in the site's time zone. */
  quietStart: string;
  quietEnd: string;
}

export type NotificationSettingsPatch = Partial<
  Pick<NotificationSettings, "emailAlerts" | "quietHoursEnabled" | "quietStart" | "quietEnd">
>;
