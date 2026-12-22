"use client";

/**
 * Notifications section: production alerts by email and quiet hours
 * (ADR-0015). Only settings the server acts on are shown.
 */

import { useState } from "react";
import { patchNotificationSettings } from "@/lib/api/notifications";
import type { NotificationSettings } from "@/lib/contracts/notifications";
import { EmailConfirm } from "./email-confirm";
import { FormRow, TextInput, Toggle } from "./form-row";
import { SettingsSection } from "./settings-section";

const SECTION = {
  id: "notifications",
  title: "Notifications",
  description: "Get an email when your production drops, even when the app is closed.",
};

export function NotificationsSection({
  initial,
  onSaved,
}: {
  /** Null when signed out, or when the settings could not be loaded. */
  initial: NotificationSettings | null;
  onSaved: () => void;
}) {
  const [values, setValues] = useState(initial);

  if (!values) {
    return (
      <SettingsSection {...SECTION} hideSave>
        <p className="py-3 text-sm text-muted-foreground">
          Your notification settings are not available. Sign in, or reload the page to try again.
        </p>
      </SettingsSection>
    );
  }

  const update = (changes: Partial<NotificationSettings>) =>
    setValues((current) => (current ? { ...current, ...changes } : current));

  const save = async () => {
    const { emailAlerts, quietHoursEnabled, quietStart, quietEnd } = values;
    await patchNotificationSettings({ emailAlerts, quietHoursEnabled, quietStart, quietEnd });
    onSaved();
  };

  return (
    <SettingsSection {...SECTION} onSave={save} saveDisabled={!values.quietStart || !values.quietEnd}>
      <FormRow
        label="Email alerts"
        helper="One email when an unusual drop is measured, and one more if it lasts."
      >
        {!values.emailAvailable ? (
          <p className="text-sm text-muted-foreground">Email is not set up on this server yet.</p>
        ) : values.emailVerified ? (
          <Toggle
            id="email-alerts"
            checked={values.emailAlerts}
            onChange={(emailAlerts) => update({ emailAlerts })}
            label={values.emailAlerts ? `On, sent to ${values.email}` : "Off"}
          />
        ) : (
          <EmailConfirm
            email={values.email}
            codePending={values.codePending}
            onConfirmed={(saved) => {
              // Keep quiet hours the owner changed but has not saved yet.
              update({ emailVerified: saved.emailVerified, emailAlerts: saved.emailAlerts });
              onSaved();
            }}
          />
        )}
      </FormRow>

      <FormRow label="Quiet hours" helper="Emails wait until quiet hours end, in your site's local time.">
        <div className="flex flex-wrap items-center gap-3">
          <Toggle
            id="notif-quiet"
            checked={values.quietHoursEnabled}
            onChange={(quietHoursEnabled) => update({ quietHoursEnabled })}
            label={values.quietHoursEnabled ? "On" : "Off"}
          />
          <div className="flex items-center gap-2">
            <TextInput
              type="time"
              aria-label="Quiet hours start"
              value={values.quietStart}
              disabled={!values.quietHoursEnabled}
              onChange={(e) => update({ quietStart: e.target.value })}
            />
            <span className="text-sm text-muted-foreground">–</span>
            <TextInput
              type="time"
              aria-label="Quiet hours end"
              value={values.quietEnd}
              disabled={!values.quietHoursEnabled}
              onChange={(e) => update({ quietEnd: e.target.value })}
            />
          </div>
        </div>
      </FormRow>
    </SettingsSection>
  );
}
