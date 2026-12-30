import { defineConfig } from "vite";
import { styleFiles } from "./scripts/style-files.mjs";

export default defineConfig({
  base: "./",
  plugins: [styleFiles()],
  build: {
    lib: {
      entry: {
        index: "src/index.ts",
        "icons/index": "src/icons/index.tsx",
        "icons/semantic": "src/icons/semantic.ts",
        editor: "src/editor/index.ts",
        terminal: "src/terminal/index.ts",
      },
      formats: ["es"],
      fileName: (_format, entry) => `${entry}.js`,
      cssFileName: "style",
    },
    rollupOptions: {
      external: (id) =>
        /^(react|react-dom)(\/|$)/.test(id) ||
        (id.startsWith("monaco-editor/") && !id.includes("?worker")),
    },
  },
  worker: { format: "es" },
});
