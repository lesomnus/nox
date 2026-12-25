import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { shortcuts } from "./shortcuts";

/* docs/guide.md has one table of shortcuts per group. This keeps it equal to what Studio shows. */
const guide = readFileSync(
  resolve(import.meta.dirname, "../../docs/guide.md"),
  "utf8",
);
const pc = (key: string) => (key === "⌘" ? "Ctrl" : key);
const write = (keys: string[]) => keys.map(pc).join("+");

/** The rows of the table below a heading, without its head. */
function table(heading: string) {
  const [, rest] = guide.split(`\n### ${heading}\n`);
  expect(rest, `The guide has no table for ${heading}`).toBeDefined();
  return rest
    .split(/\n#+ /)[0]
    .split("\n")
    .filter((line) => line.startsWith("| `"))
    .map((line) => {
      const [, keys, action] = /^\| `(.+?)`\s*\| (.+?)\s*\|$/.exec(line)!;
      return { keys, action };
    });
}

it.each(shortcuts)("the guide lists the shortcuts for $group", (group) => {
  expect(table(group.group)).toEqual(
    group.keys.map(([keys, action]) => ({ keys: write(keys), action })),
  );
});

it("mentions no shortcut that Studio does not have", () => {
  const known = new Set(
    shortcuts.flatMap(({ keys }) => keys.map(([combo]) => write(combo))),
  );
  // Both work, but the list in Studio leaves them out.
  known.add("?").add("Ctrl+Y");
  const mentioned = [...guide.matchAll(/`([^`\n]+)`/g)]
    .map(([, code]) => code)
    .filter((code) =>
      /^((Ctrl|Shift|Alt)\+.+|[A-Z/?]|F\d+|Esc|Enter|Tab|Del|Space)$/.test(
        code,
      ),
    );
  expect(mentioned.filter((code) => !known.has(code))).toEqual([]);
  expect(mentioned.length).toBeGreaterThan(20);
});

it("has every picture that it shows", () => {
  const pictures = [...guide.matchAll(/\]\((images\/[^)]+)\)/g)];
  expect(pictures.length).toBeGreaterThan(5);
  for (const [, path] of pictures)
    expect(
      readFileSync(resolve(import.meta.dirname, "../../docs", path)).length,
    ).toBeLessThan(200 * 1024);
});
