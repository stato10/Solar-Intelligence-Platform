import { continueSetup, fillSite, newOwner, signIn, signUp } from "./support/owner";
import { DAILY_KWH_PER_KW } from "./support/settings.mjs";
import { expect, test } from "./support/test";

const SYSTEM_KW = 10;
/** One price for used and sold energy, so the money does not depend on the share used at home. */
const RATE = 0.5;
/** Onboarding asks for no loss figure; the API assumes 14 %. */
const SYSTEM_LOSS = 0.14;
// 10 kW x 5 kWh x 0.86 = 43 kWh a day; x 0.5 = 21.50 a day; x 30 = 645 a month.
const DAILY_KWH = SYSTEM_KW * DAILY_KWH_PER_KW * (1 - SYSTEM_LOSS);
/** What the dashboard and the sidebar say only about a connected, reporting inverter. */
const CLAIMS_LIVE = /^Live data|All systems connected|Your system is running well/;

test("a visitor signs up, sets up a site, and finds it on the dashboard", async ({ page, isMobile }) => {
  const owner = newOwner();
  const openMenu = async () => {
    if (isMobile) await page.getByRole("button", { name: "Open menu" }).click();
  };
  const preview = page.getByRole("heading", { name: "See how much your solar could save you." });
  const production = page.getByRole("region", { name: "Expected and produced energy" });
  const money = page.getByRole("region", { name: "Supporting data" });

  await test.step("the preview dashboard leads to the sign-up form", async () => {
    await page.goto("/dashboard");
    await expect(preview).toBeVisible();
    const tour = page.getByRole("dialog");
    for (let i = 0; i < 3; i++) await tour.getByRole("button", { name: "Continue" }).click();
    await tour.getByRole("button", { name: "Start Exploring" }).click();
    await expect(tour).toBeHidden();
    await page.getByRole("link", { name: "Create free account" }).click();
    await signUp(page, owner);
    await expect(page).toHaveURL(/\/onboarding$/);
  });

  await test.step("the session token is out of reach of page scripts", async () => {
    const token = (await page.context().cookies()).find((cookie) => cookie.name === "sip.accessToken");
    expect(token).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" });
    const readable = await page.evaluate(() => document.cookie + JSON.stringify({ ...localStorage }));
    expect(readable).not.toContain(token!.value);
  });

  await test.step("onboarding", async () => {
    await fillSite(page, "My roof");
    await page.locator("#size").fill(String(SYSTEM_KW));
    await continueSetup(page);
    const car = page.getByRole("button", { name: "Electric vehicle" });
    await car.click();
    await expect(car).toHaveAttribute("aria-pressed", "true");
    await continueSetup(page);
    await page.locator("#selfRate").fill(String(RATE));
    await page.locator("#exportRate").fill(String(RATE));
    await page.getByRole("button", { name: "Finish Setup" }).click();
    await expect(page.getByRole("heading", { name: "Your solar profile is ready" })).toBeVisible();
    await page.getByRole("button", { name: "Go to Dashboard" }).click();
  });

  const expectOwnNumbers = async () => {
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText("Currently viewing: My roof")).toBeVisible();
    // Both the sun and the weather came through the API's real adapters.
    await expect(page.getByText("Live local weather data is being used for this site.")).toBeVisible();
    await expect(production.getByText(`${DAILY_KWH.toFixed(1)} kWh`).first()).toBeVisible();
    // No inverter is connected, so nothing may read as measured.
    await expect(production.getByText("Estimated production")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Your inverter isn't connected yet." })).toBeVisible();
    await expect(page.getByText("No inverter connected").first()).toBeAttached(); // the sidebar has caught up
    await expect(page.getByText(CLAIMS_LIVE)).toHaveCount(0);
    await expect(money.getByText(`₪${(DAILY_KWH * RATE).toFixed(2)}`)).toBeVisible();
    await expect(money.getByText(`₪${(DAILY_KWH * RATE * 30).toFixed(2)}`)).toBeVisible();
  };
  await test.step("the dashboard shows the owner's own site, energy and money", expectOwnNumbers);

  await test.step("Settings holds what onboarding saved", async () => {
    await openMenu();
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page.locator("#sys-size")).toHaveValue(String(SYSTEM_KW));
  });

  await test.step("signing out hides the site", async () => {
    await openMenu();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/auth$/);
    await page.goto("/dashboard");
    await expect(preview).toBeVisible();
    await expect(page.getByText("My roof")).toHaveCount(0);
  });

  await test.step("signing in again goes straight back to it", async () => {
    await page.goto("/auth");
    await signIn(page, owner);
    await expectOwnNumbers();
  });

  await test.step("a connected inverter turns the site live", async () => {
    await openMenu();
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Connect inverter", exact: true }).click();
    await page.getByLabel("Vendor").selectOption("mock");
    await page.getByLabel(/^API key/).fill("demo");
    await page.getByRole("button", { name: "Verify and connect" }).click();
    await expect(page.getByRole("button", { name: "Disconnect inverter" })).toBeVisible();
    await expect(page.getByText("No inverter connected")).toHaveCount(0);
    await expect(async () => {
      await page.goto("/dashboard");
      await expect(page.getByText("Your system is running well")).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.getByText("Your inverter isn't connected yet.")).toHaveCount(0);
    await openMenu();
    await expect(page.getByText("All systems connected")).toBeVisible();
  });
});
