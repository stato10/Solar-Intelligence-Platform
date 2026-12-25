import type { Page } from "@playwright/test";
import { continueSetup, fillSite, newOwner, signUp } from "./support/owner";
import { expect, test } from "./support/test";

/** The server saves the next POST to `path`, but its answer never reaches the browser. */
async function loseNextAnswer(page: Page, path: string) {
  await page.route(`**/api/backend/${path}`, async (route) => {
    await route.fetch();
    await route.abort("connectionreset");
  }, { times: 1 });
}

const NO_ANSWER = "The server did not answer. Your details are still here, so you can try again.";

test("setup continues after the connection drops, without a second site", async ({ page }) => {
  await page.goto("/auth?mode=register");
  await signUp(page, newOwner());
  await fillSite(page, "Dropped line");

  await loseNextAnswer(page, "sites");
  await continueSetup(page);
  await expect(page.getByText(NO_ANSWER)).toBeVisible();
  await loseNextAnswer(page, "solar-systems");
  await continueSetup(page);
  await expect(page.getByText(NO_ANSWER)).toBeVisible();
  await continueSetup(page);
  await expect(page.getByRole("heading", { name: "What do you have at home?" })).toBeVisible();
  await continueSetup(page);

  await loseNextAnswer(page, "tariffs");
  await page.getByRole("button", { name: "Finish Setup" }).click();
  await expect(page.getByText(NO_ANSWER)).toBeVisible();
  await page.getByRole("button", { name: "Finish Setup" }).click();
  await expect(page.getByRole("heading", { name: "Your solar profile is ready" })).toBeVisible();

  const sites = await page.request.get("/api/backend/sites");
  expect((await sites.json()).data).toHaveLength(1);
});
