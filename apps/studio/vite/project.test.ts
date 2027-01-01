import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfigFromFile } from "vite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { findViteConfig } from "./project";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "nox-project-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const env = { command: "serve", mode: "development" } as const;
const sources = {
  ts: 'export default { define: { NAME: "ts" } };',
  mts: 'export default { define: { NAME: "mts" } };',
  js: 'export default { define: { NAME: "js" } };',
  mjs: 'export default { define: { NAME: "mjs" } };',
  cjs: 'module.exports = { define: { NAME: "cjs" } };',
  cts: 'module.exports = { define: { NAME: "cts" } };',
};

test("an app without a Vite configuration has none", () => {
  expect(findViteConfig(root)).toBeUndefined();
});

test.each(Object.entries(sources))(
  "finds vite.config.%s, which Vite reads",
  async (extension, source) => {
    const file = join(root, `vite.config.${extension}`);
    writeFileSync(file, source);
    expect(findViteConfig(root)).toBe(file);
    const loaded = await loadConfigFromFile(env, file, root);
    expect(loaded?.config.define).toEqual({ NAME: extension });
  },
);
