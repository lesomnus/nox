import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { defaultClientConditions, defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import type { ExecutionPolicy } from "./src/client/protocol";
import { noxStudio } from "./vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const workspace = resolve(root, "../..");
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
    // Keeps the state of the screen while its properties change.
    react({ include: /\.[jt]sx$/ }),
    noxStudio({
      workspace,
      screen: resolve(
        workspace,
        process.env.NOX_SCREEN ?? "apps/studio/fixtures/profile.tsx",
      ),
      examples: resolve(root, "fixtures"),
      stateDir: process.env.NOX_STUDIO_STATE_DIR,
      executionPolicy: executionPolicy(process.env.NOX_STUDIO_EXECUTION_POLICY),
    }),
  ],
});
