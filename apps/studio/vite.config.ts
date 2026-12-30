import { join, relative, resolve } from "node:path";
import { defaultClientConditions, defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import type { ExecutionPolicy } from "./src/client/protocol";
import { noxStudio } from "./vite";
import { slashes } from "./vite/components";
import { base, packageRoot as workspace } from "./vite/config";
import { LiveApp } from "./vite/live-app";
import { ScreenNetwork } from "./vite/screen-network";
import { findScreens } from "./vite/screens";
import { wantsTailwind } from "./vite/tailwind-setting";

// Studio on the examples of this repository. `vite/project.ts` opens other projects.
// The edit server refuses anything else.
const executionPolicy = (value?: string) =>
  (value || undefined) as ExecutionPolicy | undefined;
const screen = resolve(
  workspace,
  process.env.NOX_SCREEN || "apps/studio/fixtures/profile.tsx",
);
const patterns = ["apps/studio/fixtures/*.tsx"];
const stateDir = process.env.NOX_STUDIO_STATE_DIR || undefined;
const screens = () => [
  ...new Set([
    slashes(relative(workspace, screen)),
    ...findScreens(workspace, patterns),
  ]),
];
// The same reader of types as for other projects, so that components of a screen that are not from
// Nox have their properties here too. Most of the tests have none, and do without the time it takes.
const openApp = () =>
  LiveApp.open({
    screen,
    screens,
    request: { root: workspace, screens: screens() },
    directory: stateDir ? resolve(stateDir) : join(workspace, ".nox-studio"),
    tailwind: wantsTailwind(),
  });

export default defineConfig(async () => ({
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
      "react/jsx-runtime",
    ],
  },
  plugins: [
    // Keeps the state of the screen while its properties change.
    react({ include: /\.[jt]sx$/ }),
    noxStudio({
      workspace,
      screen,
      screens: patterns,
      app: process.env.NOX_STUDIO_TYPES === "off" ? undefined : await openApp(),
      ownNox: true,
      stateDir,
      // The tests have one of their own.
      network: await ScreenNetwork.open(
        process.env.NOX_STUDIO_CONFIG_DIR || workspace,
      ),
      executionPolicy: executionPolicy(process.env.NOX_STUDIO_EXECUTION_POLICY),
    }),
  ],
}));
