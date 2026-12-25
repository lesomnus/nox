import { defineConfig } from "vitest/config";
import { defaultClientConditions, defaultServerConditions } from "vite";

export default defineConfig({
  resolve: {
    conditions: ["nox-source", ...defaultClientConditions],
    dedupe: ["react", "react-dom"],
  },
  // Tests run in Node, which reads the source as well, so no build is needed.
  ssr: { resolve: { conditions: ["nox-source", ...defaultServerConditions] } },
  test: {
    include: [
      "src/**/*.test.ts",
      "src/**/*.test.tsx",
      "apps/studio/src/**/*.test.ts",
      "tooling/**/*.test.ts",
    ],
  },
});
