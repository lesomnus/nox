import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { editorGlob, formatted, isFormatFile, readFormats } from "./format";

let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "nox-format-"));
  // Settings of the machine that runs the tests do not count.
  write(".git/HEAD", "");
  write("package.json", "{}");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const write = (name: string, text: string) => {
  mkdirSync(dirname(join(root, name)), { recursive: true });
  writeFileSync(join(root, name), text);
};
const usePrettier = () => {
  mkdirSync(join(root, "node_modules"));
  symlinkSync(
    resolve("node_modules/prettier"),
    join(root, "node_modules/prettier"),
    "junction",
  );
};
const readAll = (...names: string[]) =>
  readFormats(
    root,
    names.map((name) => join(root, name)),
  );
const read = async (...names: string[]) => (await readAll(...names)).format;

describe("the settings of the formatter", () => {
  it("come from Prettier, with its defaults and overrides for some files", async () => {
    usePrettier();
    write(
      ".prettierrc.json",
      JSON.stringify({
        singleQuote: true,
        semi: false,
        printWidth: 100,
        overrides: [
          { files: "src/old/**", options: { useTabs: true, tabWidth: 8 } },
        ],
      }),
    );
    const usual = {
      useTabs: false,
      tabWidth: 2,
      semi: false,
      singleQuote: true,
      jsxSingleQuote: false,
      arrowParens: "always",
      quoteProps: "as-needed",
      printWidth: 100,
    };
    expect(await read("src/a.tsx", "src/b.tsx", "src/old/c.tsx")).toEqual({
      default: usual,
      files: { "src/old/c.tsx": { ...usual, useTabs: true, tabWidth: 8 } },
    });
    // The next answer is about the file as it is then.
    write(".prettierrc.json", '{ "bracketSameLine": true }');
    expect((await read("src/a.tsx")).default).toMatchObject({
      bracketSameLine: true,
      singleQuote: false,
    });
    write(".prettierrc.json", "{ nothing that anybody can read");
    expect(await read("src/a.tsx")).toEqual({ default: {} });
  });

  it("are the ones of the code if nobody wrote any", async () => {
    usePrettier();
    expect(await read("src/a.tsx")).toEqual({ default: {} });
  });

  it("come from .editorconfig without Prettier", async () => {
    write(
      ".editorconfig",
      `# Settings
root = true
[*]
indent_style = space
indent_size = 4
max_line_length = 120
[src/tabs/**.{ts,tsx}]
indent_style = tab
[*.md]
max_line_length = off
`,
    );
    write("src/.editorconfig", "[*.tsx]\nmax_line_length = 90\n");
    expect(await read("a.tsx", "src/b.tsx", "src/tabs/c.tsx", "d.md")).toEqual({
      default: { useTabs: false, tabWidth: 4, printWidth: 120 },
      files: {
        "src/b.tsx": { useTabs: false, tabWidth: 4, printWidth: 90 },
        "src/tabs/c.tsx": { useTabs: true, tabWidth: 4, printWidth: 90 },
        "d.md": { useTabs: false, tabWidth: 4, printWidth: 1000 },
      },
    });
  });

  it("come from JSON for Prettier where it is not installed", async () => {
    write(".editorconfig", "[*]\nindent_size = 4\nmax_line_length = 90\n");
    write(".prettierrc.json", '{ "singleQuote": true, "printWidth": 70 }');
    expect((await read("src/a.tsx")).default).toEqual({
      useTabs: false,
      tabWidth: 4,
      printWidth: 70,
      semi: true,
      singleQuote: true,
      jsxSingleQuote: false,
      arrowParens: "always",
      quoteProps: "as-needed",
    });
  });

  it("come from package.json without Prettier as well", async () => {
    write("package.json", '{ "prettier": { "arrowParens": "avoid" } }');
    write(".prettierrc.yaml", "semi: false");
    const { format, notices } = await readAll("src/a.tsx");
    expect(format.default).toMatchObject({ arrowParens: "avoid", semi: true });
    expect(notices).toEqual([]);
  });

  it("say what needs Prettier where it is not installed", async () => {
    write(
      ".prettierrc.json",
      '{ "semi": false, "overrides": [{ "files": "*.tsx", "options": {} }] }',
    );
    const some = await readAll("src/a.tsx", "src/b.tsx");
    expect(some.format.default.semi).toBe(false);
    expect(some.notices).toEqual([
      "Studio ignores the `overrides` in .prettierrc.json, because Prettier is not installed in this project. The other settings count for all files. Install `prettier` to have all of them.",
    ]);
    // The file next to the screen is the one that counts.
    write("src/prettier.config.mjs", "export default { semi: false }");
    const none = await readAll("src/a.tsx");
    expect(none.format).toEqual({ default: {} });
    expect(none.notices).toEqual([
      "Studio cannot read the Prettier settings in src/prettier.config.mjs, because Prettier is not installed in this project. New code follows the file it is written to. Install `prettier` to have your settings.",
    ]);
    write("lib/.prettierrc", "semi: false\n");
    expect((await readAll("lib/a.tsx")).notices[0]).toContain(
      "lib/.prettierrc,",
    );
    usePrettier();
    const all = await readAll("src/a.tsx");
    expect(all.notices).toEqual([]);
    expect(all.format.default.semi).toBe(false);
  });

  it("say why Prettier refuses them", async () => {
    usePrettier();
    write(".prettierrc.json", "{ nothing that anybody can read");
    const [notice, ...others] = (await readAll("src/a.tsx")).notices;
    expect(notice).toMatch(/^Prettier refuses the settings of this project/);
    expect(notice).not.toContain("\n");
    expect(others).toEqual([]);
  });

  it("reads the patterns of .editorconfig", () => {
    const cases: [string, string, boolean][] = [
      ["*", "a/b.tsx", true],
      ["*.tsx", "a/b.tsx", true],
      ["*.{js,ts}", "b.tsx", false],
      ["{a,b}.tsx", "x/a.tsx", true],
      ["src/*.tsx", "src/b.tsx", true],
      ["src/*.tsx", "src/a/b.tsx", false],
      ["src/**/b.tsx", "src/b.tsx", true],
      ["/b.tsx", "a/b.tsx", false],
      ["[ab].tsx", "a.tsx", true],
      ["[!ab].tsx", "a.tsx", false],
      ["file{1..3}.tsx", "file2.tsx", true],
      ["file{1..3}.tsx", "file4.tsx", false],
      ["{single}.tsx", "{single}.tsx", true],
      ["a?c.tsx", "abc.tsx", true],
    ];
    for (const [glob, path, matches] of cases)
      expect([glob, path, editorGlob(glob)(path)]).toEqual([
        glob,
        path,
        matches,
      ]);
  });

  it("knows the files that hold them", () => {
    for (const file of [
      "/a/.prettierrc",
      "/a/.prettierrc.yaml",
      "/a/prettier.config.mjs",
      "/a/.editorconfig",
      "package.json",
    ])
      expect(isFormatFile(file)).toBe(true);
    expect(isFormatFile("/a/src/prettier.tsx")).toBe(false);
  });
});

describe("a new file", () => {
  const source = 'export const a = { b: "c" };\n';
  it("is written with the settings of the app", async () => {
    usePrettier();
    expect(await formatted(root, "src/a.tsx", source)).toBe(source);
    write(".prettierrc.json", '{ "singleQuote": true, "semi": false }');
    expect(await formatted(root, "src/a.tsx", source)).toBe(
      "export const a = { b: 'c' }\n",
    );
  });
  it("stays as it is without Prettier or with settings it refuses", async () => {
    write(".prettierrc.json", '{ "semi": false }');
    expect(await formatted(root, "a.tsx", source)).toBe(source);
    usePrettier();
    write(".prettierrc.json", '{ "tabWidth": "wide" }');
    expect(await formatted(root, "a.tsx", source)).toBe(source);
  });
});
