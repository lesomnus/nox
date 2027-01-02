import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { SETTINGS } from "../../apps/studio/vite/config-keys";

const root = resolve(import.meta.dirname, "../..");
const read = (file: string) => readFileSync(resolve(root, file), "utf8");
/** The keys in the first column of the tables. */
const rows = (text: string) =>
  [...text.matchAll(/^\| `(\w+)` +\|/gm)].map(([, key]) => key);

it("describes every option of Studio once, in the table of docs/studio.md", () => {
  const [, configuration] = read("docs/studio.md").split(
    "\n## Configuration\n",
  );
  const table = rows(configuration.split("\n## ")[0]);
  expect([...table].sort()).toEqual([...SETTINGS].sort());
});

it("leaves the options to that table in the README of the package", () => {
  const listed = rows(read("apps/studio/package/README.md"));
  expect(listed.filter((key) => SETTINGS.includes(key))).toEqual([]);
});
