import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { KNOWN_ADDRESS } from "./settings.mjs";

export interface Owner {
  fullName: string;
  email: string;
  password: string;
}

/** A new person for every test, so tests never share data and need no cleanup. */
export function newOwner(): Owner {
  return { fullName: "Dana Levi", email: `owner-${randomUUID()}@example.test`, password: `Pw-${randomUUID()}` };
}

/** Fill and send the sign-up form, which must already be showing. */
export async function signUp(page: Page, owner: Owner) {
  await page.getByLabel("Full name").fill(owner.fullName);
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Create account" }).click();
}

export async function signIn(page: Page, owner: Pick<Owner, "email" | "password">) {
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

export const continueSetup = (page: Page) => page.getByRole("button", { name: "Continue" }).click();

/** From the welcome step to the end of the site step. */
export async function fillSite(page: Page, siteName: string) {
  await page.getByRole("button", { name: "Set up your solar site" }).click();
  await page.getByLabel("Site name").fill(siteName);
  await page.getByLabel("Address").fill(KNOWN_ADDRESS.query);
  await page.getByRole("button", { name: "Resolve" }).click();
  await expect(page.getByLabel("Latitude")).toHaveValue(String(KNOWN_ADDRESS.latitude));
  await expect(page.getByLabel("Longitude")).toHaveValue(String(KNOWN_ADDRESS.longitude));
  await continueSetup(page);
  await expect(page.getByRole("heading", { name: "Your solar system specs" })).toBeVisible();
}
