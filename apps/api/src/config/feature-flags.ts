/**
 * Runtime feature flags read from the environment.
 *
 * Flags accept "true" / "false". When unset, each flag falls back to a
 * default that is safe for production.
 */

function readBooleanFlag(name: string): boolean | undefined {
  const raw = process.env[name]?.trim().toLowerCase();
  if (raw === "true") return true;
  if (raw === "false") return false;
  return undefined;
}

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * `POST /dashboard/demo/seed` — a developer tool that creates demo users,
 * sites and tariffs. Off by default in production, on by default elsewhere.
 */
export function isDemoSeedEnabled(): boolean {
  return readBooleanFlag("DEMO_SEED_ENABLED") ?? !isProduction();
}

/**
 * `POST /dashboard/aggregate` — the stateless anonymous demo dashboard the
 * web app shows to logged-out visitors. It never touches persisted data, so
 * it stays on by default; set PUBLIC_DEMO_ENABLED=false to disable it.
 */
export function isPublicDemoEnabled(): boolean {
  return readBooleanFlag("PUBLIC_DEMO_ENABLED") ?? true;
}

export const BOOLEAN_FLAG_NAMES = ["DEMO_SEED_ENABLED", "PUBLIC_DEMO_ENABLED"] as const;
