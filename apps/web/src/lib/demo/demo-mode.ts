/**
 * The public demo (ADR-0019, docs/live-demo.md): this web app in front of
 * apps/engine/demo, which replays a recorded sample site and saves nothing.
 *
 * Server-only switch: `DEMO_MODE=true`. Never set it where real owners sign in,
 * because every visitor gets the sample session.
 */
export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "true";
}

/** The recorded site in apps/engine/demo/data/site.json. */
export const DEMO_SITE_ID = "2b64de99-b08f-47be-9c8e-845da9ee9b9b";

/** Not a credential: the demo API ignores it. Pages only check that a session exists. */
export const DEMO_SESSION_VALUE = "demo";

/** `providers` value of the recorded dashboard: neither live nor a failed provider. */
export const DEMO_DATA_SOURCE = "DEMO_SAMPLE";

/** Pages that would ask a visitor for an account or for their own system. */
export function isAccountPath(pathname: string): boolean {
  return /^\/(auth|onboarding)(\/|$)/.test(pathname);
}
