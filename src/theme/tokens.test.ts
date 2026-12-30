import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const files = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.(css|tsx?)$/.test(file) && !/\.test\./.test(file))
  .map((file) => readFileSync(join(root, file), "utf8"));

it("defines every token that is used without a fallback", () => {
  const defined = new Set(
    files.flatMap((text) =>
      [...text.matchAll(/(--ui-[\w-]+)["'\]]*\s*:/g)].map((match) => match[1]),
    ),
  );
  const used = files.flatMap((text) =>
    [...text.matchAll(/var\(\s*(--ui-[\w-]+)\s*\)/g)].map((match) => match[1]),
  );
  expect([...new Set(used)].filter((name) => !defined.has(name))).toEqual([]);
});
