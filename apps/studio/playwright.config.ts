import { defineConfig } from "@playwright/test";
// Only the tests that need the types of an app wait for them. See `types` in `tests/studio.ts`.
process.env.NOX_STUDIO_TYPES ??= "off";

export default defineConfig({
  testDir: "./tests",
  // One at a time unless asked: the specs are sensitive to a busy machine.
  workers: Number(process.env.NOX_STUDIO_WORKERS ?? 1),
  // Every test starts its own Vite, which a busy machine or a CI runner slows down a lot.
  timeout: 120_000,
  expect: { timeout: 10_000 },
  use: {
    // Studio has one for the time that no server answers, and `page.route` does not see what goes
    // through it. `blank.spec.ts` is about that time.
    serviceWorkers: "block",
    launchOptions: { executablePath: process.env.NOX_CHROMIUM },
  },
});
