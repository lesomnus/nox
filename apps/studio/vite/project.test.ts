import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfigFromFile } from "vite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { findViteConfig, viteOf } from "./project";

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

test("the names of before win over cjs and cts", () => {
  // Each comes before those that are there already, which are the later ones of the list.
  for (const extension of ["cts", "cjs", "mjs", "js", "mts", "ts"]) {
    const file = join(root, `vite.config.${extension}`);
    writeFileSync(file, "");
    expect(findViteConfig(root)).toBe(file);
  }
});

test("says so if there is no Vite configuration, unless none is meant", async () => {
  const found = await viteOf(undefined, root);
  expect(found).toMatchObject({ app: {}, directory: root });
  expect(found.notice).toContain(`There is no vite.config.* in ${root},`);
  expect(found.notice).toContain("`vite: false`");
  expect(found.notice).not.toContain("\n");

  expect((await viteOf(false, root)).notice).toBeUndefined();
  expect((await viteOf({ base: "/a/" }, root)).notice).toBeUndefined();

  mkdirSync(join(root, "web"));
  writeFileSync(join(root, "web/vite.config.cjs"), sources.cjs);
  const named = await viteOf("web/vite.config.cjs", root);
  expect(named).toMatchObject({
    app: { define: { NAME: "cjs" } },
    directory: join(root, "web"),
  });
  expect(named.notice).toBeUndefined();
  await expect(viteOf("vite.other.ts", root)).rejects.toThrow("does not exist");

  writeFileSync(join(root, "vite.config.cts"), sources.cts);
  expect((await viteOf(undefined, root)).notice).toBeUndefined();
});
