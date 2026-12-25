import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { defaultClientConditions, defineConfig } from "vite";
import type { ExecutionPolicy } from "./src/client/protocol";
import { noxStudio } from "./vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const workspace = resolve(root, "../..");
// Only a file explicitly chosen at startup is shown. The browser never supplies its path.
const screen = resolve(
  workspace,
  process.env.NOX_SCREEN ?? "apps/studio/fixtures/profile.tsx",
);
// The edit server refuses anything else.
const executionPolicy = (value?: string) =>
  (value || undefined) as ExecutionPolicy | undefined;
export default defineConfig({
  root,
  server: {
    host: "127.0.0.1",
    port: 6010,
    cors: false,
    fs: { allow: [workspace] },
  },
  resolve: {
    conditions: ["nox-source", ...defaultClientConditions],
    dedupe: ["react", "react-dom"],
    alias: { "@screen": screen, "@screen-source": screen + "?raw" },
  },
  optimizeDeps: {
    exclude: ["@lesomnus/nox"],
    // Imported by Nox sources, which the startup scan does not visit.
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-dev-runtime",
    ],
  },
  plugins: [
    noxStudio({
      workspace,
      screen,
      stateDir: process.env.NOX_STUDIO_STATE_DIR,
      executionPolicy: executionPolicy(process.env.NOX_STUDIO_EXECUTION_POLICY),
    }),
  ],
});
