import { defineConfig, devices } from "@playwright/test";

// Set NOX_BROWSER_PORT to run beside another checkout.
const port = Number(process.env.NOX_BROWSER_PORT ?? 6009);

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 30000,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
    launchOptions: {
      args: [
        "--no-zygote",
        "--disable-gpu",
        "--renderer-process-limit=1",
        "--num-raster-threads=1",
      ],
    },
  },
  webServer: {
    command: `vite preview --outDir ${process.env.NOX_STORYBOOK ?? "storybook-static"} --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/iframe.html`,
    timeout: 30000,
  },
});
