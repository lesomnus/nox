import { defineConfig } from "vitest/config";
import { defaultClientConditions, defaultServerConditions } from "vite";

export default defineConfig({
  resolve: {
    conditions: ["nox-source", ...defaultClientConditions],
    dedupe: ["react", "react-dom"],
  },
  // Tests run in Node, which reads the source as well, so no build is needed. Node gets the same
  // conditions, and packages use "module" for files that only a bundler can read.
  ssr: {
    resolve: {
      conditions: [
        "nox-source",
        ...defaultServerConditions.filter((c) => c !== "module"),
      ],
    },
  },
  test: {
    include: [
      "src/**/*.test.ts",
      "src/**/*.test.tsx",
      "apps/studio/src/**/*.test.ts",
      "apps/studio/src/**/*.test.tsx",
      "apps/studio/agent/**/*.test.ts",
      "apps/studio/vite/**/*.test.ts",
      "tooling/**/*.test.ts",
      "tooling/**/*.test.tsx",
    ],
  },
});
