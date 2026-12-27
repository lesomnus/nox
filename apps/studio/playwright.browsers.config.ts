import { defineConfig, devices } from "@playwright/test";
import studio from "./playwright.config";

/**
 * The smoke tests in the browsers that the other specs do not cover:
 * `npx playwright test --config apps/studio/playwright.browsers.config.ts --project firefox`.
 * NOX_FIREFOX and NOX_WEBKIT name a local executable, like NOX_CHROMIUM.
 */
export default defineConfig({
  ...studio,
  testMatch: "smoke.spec.ts",
  use: { serviceWorkers: "block" },
  projects: [
    {
      name: "firefox",
      use: {
        ...devices["Desktop Firefox"],
        launchOptions: { executablePath: process.env.NOX_FIREFOX },
      },
    },
    {
      name: "webkit",
      use: {
        ...devices["Desktop Safari"],
        launchOptions: { executablePath: process.env.NOX_WEBKIT },
      },
    },
  ],
});
