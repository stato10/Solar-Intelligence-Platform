import { newOwner, signIn, signUp } from "./support/owner";
import { expect, test } from "./support/test";

test("a refused sign-up or sign-in says why and lets no one in", async ({ page }) => {
  const owner = newOwner();
  await page.goto("/auth?mode=register");

  await signUp(page, { ...owner, password: "short" });
  await expect(page.getByText("Password must contain at least 8 characters.")).toBeVisible();

  await signUp(page, owner);
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.context().clearCookies();

  await page.goto("/auth?mode=register");
  await signUp(page, owner);
  await expect(page.getByText("User already exists")).toBeVisible();

  await page.goto("/auth");
  await signIn(page, { email: owner.email, password: "not-the-password" });
  await expect(page.getByText("Invalid credentials")).toBeVisible();

  await expect(page).toHaveURL(/\/auth$/);
  expect((await page.context().cookies()).map((cookie) => cookie.name)).not.toContain("sip.accessToken");
});

test.describe("before the page's script is ready", () => {
  test.use({ javaScriptEnabled: false });

  test("a password never ends up in the address", async ({ page }) => {
    await page.goto("/auth");
    const sent = page.waitForRequest((request) => request.isNavigationRequest());
    await signIn(page, newOwner());
    expect((await sent).url()).not.toContain("password");
  });
});
