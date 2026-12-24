# ADR-0015: Production alerts by email first, browser push once hosted

**Status:** Proposed
**Date:** 2026-12-22
**Deciders:** Avraham

## Context
The production alert (ADR-0014) is computed with the app closed, but it can only be seen inside the
app. Avraham wants it to reach the owner by email or on the phone. The product runs on his own PC
today, no hosting is chosen, and the MVP should stay free. Accounts are created without checking the
email address.

## Decision
1. **Email is the first channel.** It reaches a phone from any server that has internet access,
   including the PC, and needs nothing installed.
2. **Sent over SMTP behind an `EmailSender` interface.** Free with a Gmail app password now; a mail
   provider later is a change of env vars. Without `SMTP_HOST` email is off and Settings says so.
   TLS is required except to a server on the same machine.
3. **Opt-in through a confirmed address.** Turning email on sends a six-digit code to the account's
   address, typed back in Settings. A code and not a link, because a link to `localhost` is dead on
   the phone that reads the email. A changed address must be confirmed again. Codes: keyed hash only,
   15 minutes, 5 attempts, one a minute, 5 a day.
4. **At most two emails per alert:** when it opens, and when an early warning becomes a lasting one.
   No "resolved" email.
5. **Quiet hours,** on by default 21:00-07:00 in the site's time zone. The check judges yesterday
   shortly after midnight, so without them the email would come at night. Messages wait, never drop.
6. **`AlertDelivery` records each message.** Unique per alert, channel and stage, and claimed by an
   update that only one process can win. Failures are retried for about 40 hours; an address the mail
   server refuses is not retried. A message goes out only while the inverter's readings are current
   (synced in the last 45 minutes), so a drop that ended while the server was off is not sent. A crash between sending and recording can repeat one email.
7. **The email holds the whole alert** (figures, money, advice), so it is useful when the app cannot
   be reached. It is English like the UI. Its advice sentences are a copy of the web's; a test fails
   when the two differ.
8. **Settings shows only what the server does.** The old channel, category, SMS and weekly digest
   switches were never saved, so they are gone.

## Options Considered
| Option | Pros | Cons |
| --- | --- | --- |
| **Email over SMTP (chosen)** | Works from the PC today; free; any provider | Can land in spam; some free hosts block SMTP |
| Browser push (VAPID) | Free, immediate, no address needed | A phone needs the site on public HTTPS, and an iPhone also needs it added to the home screen; on the PC it only notifies that PC |
| Email through one provider's HTTP API | Not affected by SMTP blocks | Needs an account and usually a verified domain; ties us to a vendor |
| SMS or WhatsApp | Hard to miss | Costs per message, business approval |

## Consequences
- **On the PC:** alerts go out only while the PC, Postgres and the API are running. After a sleep or
  shutdown the readings are synced and checked first, then alerts that are still open go out: late,
  not lost. A drop that opens
  and closes entirely while the PC is off is never emailed.
- **Hosted:** works around the clock. Check the host's SMTP rule first: Render's free web services
  [block ports 25, 465 and 587](https://render.com/changelog/free-web-services-will-no-longer-allow-outbound-traffic-to-smtp-ports),
  while Oracle Cloud blocks only
  [port 25](https://docs.oracle.com/en-us/iaas/releasenotes/changes/f7e95770-9844-43db-916c-6ccbaf2cfe24).
  Where it is blocked, add an HTTP sender behind the same interface.
- A personal Gmail account has a daily sending limit and is not a product sender. Before real
  customers: own domain with SPF, DKIM and DMARC, and one-click unsubscribe (X40).
- Emails carry the owner's address and site name through the mail provider, which becomes a data
  processor to name in the privacy policy. Logs hold neither.
- Browser push fits as a second `NotificationChannel` once there is a public HTTPS address (X36).

## Action Items
1. [x] Settings, address confirmation, delivery, email.
2. [ ] Avraham: create the app password and set `SMTP_*` in `.env` (`docs/local-testing.md`).
3. [ ] X36: browser push after hosting is chosen.
4. [ ] X40: sender domain and one-click unsubscribe before real customers.
