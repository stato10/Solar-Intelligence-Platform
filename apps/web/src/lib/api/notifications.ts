import type { NotificationSettings, NotificationSettingsPatch } from "@/lib/contracts/notifications";
import { API_ENDPOINTS } from "./endpoints";
import { settingsRequest } from "./settings-persist";

/** The API waits for the mail server, which can take longer than a normal save. */
const SEND_TIMEOUT_MS = 45_000;

export function fetchNotificationSettings(accessToken: string): Promise<NotificationSettings> {
  return settingsRequest("GET", API_ENDPOINTS.notifications.settings, undefined, accessToken);
}

export function patchNotificationSettings(patch: NotificationSettingsPatch): Promise<NotificationSettings> {
  return settingsRequest("PATCH", API_ENDPOINTS.notifications.settings, patch);
}

export function sendEmailCode(): Promise<{ sent: true; validMinutes: number }> {
  return settingsRequest("POST", API_ENDPOINTS.notifications.emailCode, {}, undefined, SEND_TIMEOUT_MS);
}

export function confirmEmailCode(code: string): Promise<NotificationSettings> {
  return settingsRequest("POST", API_ENDPOINTS.notifications.emailConfirm, { code });
}
