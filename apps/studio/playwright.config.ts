import { defineConfig } from "@playwright/test";
// Only the tests that need the types of an app wait for them. See `types` in `tests/studio.ts`.
process.env.NOX_STUDIO_TYPES ??= "off";

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  // Every test starts its own Vite, which a busy machine or a CI runner slows down a lot.
  timeout: 120_000,
  expect: { timeout: 10_000 },
  use: {
    launchOptions: { executablePath: process.env.NOX_CHROMIUM },
  },
});
