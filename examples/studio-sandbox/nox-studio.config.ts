import { defineConfig } from "@lesomnus/nox-studio";

export default defineConfig({
  screens: "src/pages/*.tsx",
  screen: "src/pages/assets.tsx",
  setup: "studio/setup.tsx",
});
