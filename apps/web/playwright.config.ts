import { defineConfig, devices } from "@playwright/test";
import { API_URL, ENGINE_PORT, ENGINE_URL, PROVIDERS_URL, PYTHON, WEB_URL } from "./e2e/support/settings.mjs";

/**
 * Browser tests against the whole stack: production builds of the web app and
 * the API, the engine, a real Postgres, and stand-ins for the outside providers.
 * How to run them: docs/testing-strategy.md, "Browser tests".
 */
export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  // One at a time: the API allows 10 sign-ins a minute for one address, and every
  // test comes from this machine. See "Browser tests" before adding accounts.
  workers: 1,
  // A flaky test is fixed, not retried (docs/testing-strategy.md).
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }], ["github"]] : "list",
  use: {
    baseURL: WEB_URL,
    locale: "en-US",
    timezoneId: "Asia/Jerusalem",
    actionTimeout: 15_000,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    // The whole path again on a phone; the other tests do not depend on the screen size.
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: "sign-up-to-dashboard.spec.ts" },
  ],
  // reuseExistingServer is off so a run never tests an older build left running.
  webServer: [
    { command: "node e2e/support/provider-stub.mjs", url: `${PROVIDERS_URL}/health` },
    {
      command: `"${PYTHON}" -m uvicorn src.main:app --host 127.0.0.1 --port ${ENGINE_PORT}`,
      cwd: "../engine",
      url: `${ENGINE_URL}/health`,
    },
    { command: "node e2e/support/start-api.mjs", url: `${API_URL}/health`, timeout: 120_000 },
    { command: "node e2e/support/start-web.mjs", url: `${WEB_URL}/auth` },
  ].map((server) => ({ reuseExistingServer: false, stderr: "pipe" as const, ...server })),
});
