import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import type { InlineConfig } from "vite";

/** The page of Studio. */
export const studioRoot = fileURLToPath(new URL("..", import.meta.url));
/** Holds the catalog as well, in the repository and in the package. */
export const packageRoot = resolve(studioRoot, "../..");

/** What Vite needs to serve Studio, whatever project it edits. */
export const base = {
  root: studioRoot,
  server: { host: "127.0.0.1", port: 6010, cors: false },
  resolve: { dedupe: ["react", "react-dom"] },
} satisfies InlineConfig;
