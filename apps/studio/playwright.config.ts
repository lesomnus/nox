import { defineConfig } from "@playwright/test";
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
