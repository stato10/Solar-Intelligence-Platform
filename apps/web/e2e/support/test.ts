import { expect, test as base } from "@playwright/test";
import { WEB_URL } from "./settings.mjs";

/**
 * Every test also fails when a page throws, or when anything it loads from the
 * app is missing or breaks (404 or 5xx). Next.js preloads the links it shows, so
 * this catches a link to a page that does not exist without clicking it.
 */
export const test = base.extend<{ brokenPages: void }>({
  brokenPages: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
      page.on("response", (response) => {
        const status = response.status();
        if (response.url().startsWith(WEB_URL) && (status === 404 || status >= 500)) {
          problems.push(`${status} ${response.request().method()} ${response.url()}`);
        }
      });
      await use();
      expect(problems, "errors while the test ran").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
