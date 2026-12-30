// Writes catalog.json next to this file: node tooling/catalog/export.ts
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { format } from "prettier";
import { runnerImport } from "vite";

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url));
// Node cannot load TSX, which the catalog reads the spacing tokens from.
const { module } = await runnerImport<typeof import("./data")>(
  path("data.ts"),
  { configFile: false, logLevel: "error" },
);
writeFileSync(
  path("catalog.json"),
  await format(JSON.stringify(module.catalogData()), { parser: "json" }),
);
