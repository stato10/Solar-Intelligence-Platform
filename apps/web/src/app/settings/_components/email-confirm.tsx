"use client";

import { useState } from "react";
import { confirmEmailCode, sendEmailCode } from "@/lib/api/notifications";
import type { NotificationSettings } from "@/lib/contracts/notifications";
import { TextInput } from "./form-row";

const BUTTON_CLASS =
  "rounded-lg px-4 py-2 text-sm font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-50";

/** Turns email alerts on: send a code to the account's address, then type it here. */
export function EmailConfirm({
  email,
  codePending,
  onConfirmed,
}: {
  email: string;
  /** A code sent before this page was loaded: show its field right away. */
  codePending: boolean;
  onConfirmed: (settings: NotificationSettings) => void;
}) {
  const [codeSent, setCodeSent] = useState(codePending);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    run(async () => {
      await sendEmailCode();
      setCode("");
      setCodeSent(true);
    });
  const confirm = () => run(async () => onConfirmed(await confirmEmailCode(code)));

  return (
    <div className="space-y-3">
      {codeSent ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
        >
          <label htmlFor="email-code" className="block text-sm">
            We sent a 6-digit code to <span className="break-all font-medium">{email}</span>. Enter it here:
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-36">
              <TextInput
                id="email-code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
              />
            </div>
            <button
              type="submit"
              disabled={busy || code.length !== 6}
              className={`${BUTTON_CLASS} bg-primary text-primary-foreground`}
            >
              Confirm
            </button>
            <button
              type="button"
              onClick={() => void send()}
              disabled={busy}
              className={`${BUTTON_CLASS} border border-border/70`}
            >
              Send a new code
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => void send()}
          disabled={busy}
          className={`${BUTTON_CLASS} bg-primary text-primary-foreground`}
        >
          {busy ? "Sending…" : "Turn on email alerts"}
        </button>
      )}
      {error ? (
        <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}
