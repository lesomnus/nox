// @vitest-environment node
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DraftClasses, newWords } from "./draft-classes";

let root: string;
beforeEach(() => (root = mkdtempSync(join(tmpdir(), "nox-drafts-"))));
afterEach(() => rmSync(root, { recursive: true, force: true }));
function install(version: string) {
  const at = join(root, "node_modules/tailwindcss");
  mkdirSync(at, { recursive: true });
  writeFileSync(join(root, "package.json"), "{}");
  writeFileSync(join(at, "package.json"), JSON.stringify({ version }));
}
const open = () => DraftClasses.open(root, join(root, "state"));

it("finds what a draft has that can be a class", () => {
  expect(
    newWords(
      `<b className="p-4 card">4</b>`,
      "<b className={`p-4 md:p-12 ${on ? 'bg-[#f00]' : \"-mt-2\"}`}>5</b>",
    ),
  ).toEqual(["md:p-12", "bg-[#f00]", "-mt-2"]);
});

it("gives drafts to the style sheets of Tailwind, once for each new class", async () => {
  install("4.1.0");
  const classes = (await open())!;
  expect(classes.addTo("p { color: red }", "/a.css")).toBeUndefined();
  expect(classes.addTo("import 'tailwindcss'", "/a.ts")).toBeUndefined();
  expect(classes.isRead).toBe(false);
  expect(classes.addTo("@import 'tailwindcss';", "/b.css")).toBe(
    `@import 'tailwindcss';\n@source "${classes.file}";\n`,
  );
  const draft = { before: `"p-4"`, now: `"p-4 p-5"` };
  expect(await classes.take([{ before: `"p-4"`, now: `"p-4"` }])).toEqual([]);
  expect(await classes.take([draft])).toEqual(["/b.css"]);
  expect(readFileSync(classes.file, "utf8")).toBe(draft.now);
  expect(await classes.take([draft])).toEqual([]);
});

it("gives each version a time of its own, by which Tailwind tells them apart", async () => {
  install("4.1.0");
  const classes = (await open())!;
  const clock = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
  const times: number[] = [];
  for (const now of ["p-1", "p-1 p-2", "p-3"]) {
    await classes.take([{ before: "", now }]);
    times.push(statSync(classes.file).mtimeMs - 1_800_000_000_000);
  }
  clock.mockRestore();
  expect(times.map(Math.round)).toEqual([0, 1, 2]);
});

it("leaves an app without Tailwind 4 alone", async () => {
  expect(await open()).toBeUndefined();
  install("3.4.0");
  expect(await open()).toBeUndefined();
});
