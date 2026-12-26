import { readdir, readFile, stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { dirname, extname, join, relative } from "node:path";
import { moduleOf, type Project } from "../../../tooling/catalog";
import { slashes } from "./components";
import { classesOfSheet, isModule, isSheet } from "../src/source/sheet-names";
import { classNamesIn, composes, type ClassNames } from "./class-names";

const skipped = new Set([
  ...["node_modules", "dist", "out", "target", "coverage"],
  "storybook-static",
]);
const FILES = 5000;
const LARGEST = 1_000_000;

const code = /^\.[jt]sx?$/;
/** What can have an element with a class of plain CSS. */
const pages = /^\.([cm]?[jt]sx?|html|mdx)$/;

/** The files of the app with code, without what tools write. */
async function* codeOf(
  directory: string,
  kinds: RegExp,
): AsyncGenerator<string> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(
    () => [],
  );
  for (const entry of entries) {
    if (entry.name.startsWith(".") || skipped.has(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* codeOf(path, kinds);
    else if (entry.isFile() && kinds.test(extname(path))) yield path;
  }
}

/**
 * The code of the app, starting with the folder of one of its files. That one counts whatever it
 * is called, and most uses are there.
 */
export async function* codeAround(root: string, path: string, kinds = code) {
  const seen = new Set<string>();
  const folders = dirname(path).split("/");
  // Below a folder that is not looked at, all of it counts, and not only what is next to the file.
  const isHidden = (name: string) => /^\.[^.]/.test(name) || skipped.has(name);
  const hidden = folders.map(isHidden).lastIndexOf(true);
  const near = hidden < 0 ? folders : folders.slice(0, hidden + 1);
  for (const folder of [join(root, ...near), root])
    for await (const file of codeOf(folder, kinds)) {
      if (seen.has(file)) continue;
      if (seen.add(file).size > FILES) return;
      yield file;
    }
}

/** Where the classes of a style sheet are used. */
export type StyleUses = {
  /** How many elements in the source name a class, by file. */
  classes: Record<string, { path: string; count: number }[]>;
  /** Files whose code names a class beside its elements, so that others can have it. */
  code: Record<string, string[]>;
  /** Files whose code can choose any of the classes. */
  dynamic: string[];
  /** Not all of the app was read. */
  partial?: true;
};

/** What the files name, by path, as long as they stay the same. */
const known = new Map<string, { stamp: string; names: ClassNames }>();
async function namesOf(file: string, stamp: string, source: string) {
  const before = known.get(file);
  if (before?.stamp === stamp) return before.names;
  const names = await classNamesIn(source, file);
  known.set(file, { stamp, names });
  return names;
}
const escaped = (text: string) => text.replace(/[$.*+?^()[\]{}|\\]/g, "\\$&");

/**
 * Where the classes of a style sheet are used in the app. Every element in the source counts once,
 * however often it is on the screen. The classes of a CSS Module are found by the name that a file
 * imports it under, and those of plain CSS by themselves, whichever file imports it.
 */
export async function styleUses(
  root: string,
  project: Project,
  path: string,
): Promise<StyleUses> {
  const uses: StyleUses = { classes: {}, code: {}, dynamic: [] };
  const plain = !isModule(path);
  const own = plain
    ? classesOfSheet(await readFile(join(root, path), "utf8"))
    : [];
  if (plain && !own.length) return uses;
  // Code can put a name together from its first or its last word.
  const mayName = plain
    ? new RegExp(
        [
          ...new Set(
            own.flatMap((name) => {
              const all = name.split(/[-_]+/).filter(Boolean);
              return [all[0] ?? name, all.at(-1) ?? name];
            }),
          ),
        ]
          .map(escaped)
          .join("|"),
      )
    : /\.module\.css/;
  const push = <T>(all: Record<string, T[]>, name: string, item: T) =>
    void (Object.hasOwn(all, name) ? all[name] : (all[name] = [])).push(item);
  let files = 0;
  for await (const file of codeAround(root, path, plain ? pages : code)) {
    if (++files === FILES) uses.partial = true;
    const { size, mtimeMs } = await stat(file);
    if (size > LARGEST) {
      uses.partial = true;
      continue;
    }
    const source = await readFile(file, "utf8");
    if (!mayName.test(source)) continue;
    const names = await namesOf(file, `${mtimeMs} ${size}`, source);
    const place = slashes(relative(root, file));
    if (plain) {
      for (const name of own) {
        const count = names.elements.get(name);
        if (count) push(uses.classes, name, { path: place, count });
        if (names.code.has(name) || composes(names, name))
          push(uses.code, name, place);
      }
      continue;
    }
    // A file can have two names for the same style sheet.
    const sheets = names.sheets.filter(
      (s) => moduleOf(project, place, s.module) === `/${path}`,
    );
    const counts = new Map<string, number>();
    for (const { elements } of sheets)
      for (const [name, count] of elements)
        counts.set(name, (counts.get(name) ?? 0) + count);
    for (const [name, count] of counts)
      push(uses.classes, name, { path: place, count });
    for (const name of new Set(sheets.flatMap((s) => [...s.code])))
      push(uses.code, name, place);
    if (sheets.some((s) => s.any)) uses.dynamic.push(place);
  }
  return uses;
}

export async function handleStyleUses(
  url: string | undefined,
  res: ServerResponse,
  root: string,
  project: Project,
) {
  const path = new URL(url ?? "", "http://localhost").searchParams.get("path");
  if (!isSheet(path ?? undefined) || path!.split(/[\\/]/).includes(".."))
    return void res.writeHead(400).end("Invalid request");
  const uses = await styleUses(root, project, path!).catch(() => undefined);
  if (!uses) return void res.writeHead(500).end();
  res
    .writeHead(200, { "content-type": "application/json" })
    .end(JSON.stringify(uses));
}
