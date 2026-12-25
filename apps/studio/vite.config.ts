import { resolve } from "node:path";
import { defaultClientConditions, defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import type { ExecutionPolicy } from "./src/client/protocol";
import { noxStudio } from "./vite";
import { base, packageRoot as workspace } from "./vite/config";

// Studio on the examples of this repository. `vite/project.ts` opens other projects.
// The edit server refuses anything else.
const executionPolicy = (value?: string) =>
  (value || undefined) as ExecutionPolicy | undefined;
export default defineConfig({
  ...base,
  server: { ...base.server, fs: { allow: [workspace] } },
  resolve: {
    ...base.resolve,
    conditions: ["nox-source", ...defaultClientConditions],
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
      screens: ["apps/studio/fixtures/*.tsx"],
      ownNox: true,
      stateDir: process.env.NOX_STUDIO_STATE_DIR,
      executionPolicy: executionPolicy(process.env.NOX_STUDIO_EXECUTION_POLICY),
    }),
  ],
});
