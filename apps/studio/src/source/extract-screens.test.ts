import { writeFileSync } from "node:fs";
import { format } from "prettier";
import { afterAll, expect, it } from "vitest";
import { applyBatch, extractFile } from "./commands";
import { problems } from "./compiler";
import { dump, moreSettings, writeDump } from "./conformance";
import { EditError } from "./error";
import { screens, sourceOf, types } from "./extract-cases";
import type { Format } from "./style";
import { inspect } from "./tsx";

const settings: Format[] = [
  {},
  { printWidth: 50 },
  {
    semi: false,
    singleQuote: true,
    trailingComma: "none",
    bracketSpacing: false,
    useTabs: true,
  },
  { tabWidth: 4, printWidth: 100 },
  ...moreSettings,
];
function find(text: string, id: string) {
  const at = text.search(new RegExp(`id=["']${id}["']`));
  if (at < 0) return;
  const { layers } = inspect(text).model;
  return layers.filter((l) => l.start < at && at < l.end).at(-1)!;
}

afterAll(writeDump);

it(
  "makes a component of anything on a screen, or says why not",
  async () => {
    const files: Record<string, string> = { "far-types.tsx": types };
    const wrong: string[] = [];
    let log = "";
    for (const [index, format_] of settings.entries())
      for (const [name, screen] of Object.entries(screens)) {
        const pretty = (text: string) =>
          format(text, { parser: "typescript", ...format_ });
        const source = await pretty(sourceOf(screen));
        const { id, scope } = find(source, "part")!;
        const to = find(source, "end")?.id;
        const command = { id, scope, to, name: "NewPart" };
        const key = `${name.replace(/\W+/g, "-")}`;
        const options = { format: format_, file: `${key}.tsx` };
        const attempt = async (
          what: string,
          run: () => string,
          why?: RegExp,
        ) => {
          try {
            const text = run();
            if (!index) log += `\n### ${name} ${what}\n${text}`;
            if (why) wrong.push(`${name} ${what} is not refused`);
            const best = await pretty(text);
            if (best !== text)
              wrong.push(
                `${name} ${what} ${index} is not pretty\n${text}\n---\n${best}`,
              );
            return text;
          } catch (e) {
            if (!(e instanceof EditError)) throw e;
            if (!index) log += `\n### ${name} ${what}: ${e.message}`;
            if (!why?.test(e.message))
              wrong.push(`${name} ${what} ${index}: ${e.message}`);
          }
        };
        const { refused, alone = refused } = screen;
        const extract = { type: "extract" as const, ...command };
        const module = `./${key}-part`;
        const known = { name: `${name} ${index}`, source, options };
        dump({ ...known, commands: [extract] });
        dump({
          ...known,
          name: `${known.name} beside`,
          commands: [{ ...extract, module }],
        });
        dump({
          ...known,
          name: `${known.name} alone`,
          command: extract,
          expectFile: null,
        });
        const own = await attempt(
          "here",
          () => applyBatch(source, [extract], options).source,
          refused,
        );
        const rest = await attempt(
          "beside",
          () => applyBatch(source, [{ ...extract, module }], options).source,
          alone,
        );
        const part = await attempt(
          "alone",
          () => extractFile(source, command, options),
          alone,
        );
        if (index) continue;
        if (own) files[`${key}-own.tsx`] = own;
        if (rest) files[`${key}.tsx`] = rest;
        if (part) files[`${key}-part.tsx`] = part;
        files[`${key}-before.tsx`] = source;
      }
    for (const p of problems(files, 0, true)) wrong.push(p);
    if (process.env.LOG) writeFileSync(process.env.LOG, log);
    if (process.env.LOG)
      writeFileSync(process.env.LOG + ".wrong", wrong.join("\n======\n"));
    expect(wrong.map((w) => w.split("\n")[0])).toEqual([]);
  },
  240_000 * (1 + moreSettings.length),
);

it("makes a component of any other layer, or says why not", async () => {
  const files: Record<string, string> = { "far-types.tsx": types };
  const wrong: string[] = [];
  let made = 0;
  for (const [index, [name, screen]] of Object.entries(screens).entries()) {
    const own: Format = settings[index % settings.length];
    const pretty = (text: string) =>
      format(text, { parser: "typescript", ...own });
    const source = await pretty(sourceOf(screen));
    const { layers } = inspect(source).model;
    for (const [at, { id, scope, depth }] of layers.entries()) {
      const next = layers.slice(at + 1).find((l) => l.depth <= depth);
      const to = next?.depth === depth ? next.id : undefined;
      for (const end of to ? [undefined, to] : [undefined]) {
        const key = `${name.replace(/\W+/g, "-")}-${id}-${end ?? ""}`;
        const extract = {
          ...{ type: "extract" as const, name: "NewPart" },
          ...{ id, scope, to: end },
        };
        const options = { format: own, file: `${key}.tsx` };
        const beside = { ...extract, module: `./${key}-part` };
        const known = { name: key, source, options };
        dump({ ...known, commands: [extract] });
        dump({ ...known, commands: [beside] });
        dump({ ...known, command: extract, expectFile: null });
        const attempt = async (file: string, run: () => string) => {
          try {
            files[file] = run();
          } catch (e) {
            if (!(e instanceof EditError)) throw e;
            return false;
          }
          made++;
          if ((await pretty(files[file])) !== files[file])
            wrong.push(`${file} is not pretty\n${files[file]}`);
          return true;
        };
        await attempt(
          `${key}-own.tsx`,
          () => applyBatch(source, [extract], options).source,
        );
        const isAlone = await attempt(`${key}-part.tsx`, () =>
          extractFile(source, extract, options),
        );
        if (isAlone)
          await attempt(
            `${key}.tsx`,
            () => applyBatch(source, [beside], options).source,
          );
      }
    }
  }
  wrong.push(...problems(files, 0, true));
  if (process.env.LOG)
    writeFileSync(process.env.LOG + ".more", wrong.join("\n======\n"));
  expect(made).toBeGreaterThan(500);
  expect(wrong.map((w) => w.split("\n")[0])).toEqual([]);
}, 240_000);
