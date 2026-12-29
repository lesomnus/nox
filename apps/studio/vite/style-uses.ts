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

/** The folder of a file, where most of its uses are. */
function nearOf(root: string, path: string) {
  const folders = dirname(path).split("/");
  // Below a folder that is not looked at, all of it counts, and not only what is next to the file.
  const isHidden = (name: string) => /^\.[^.]/.test(name) || skipped.has(name);
  const hidden = folders.map(isHidden).lastIndexOf(true);
  return join(root, ...(hidden < 0 ? folders : folders.slice(0, hidden + 1)));
}
/**
 * The code of the app, starting with the folder of one of its files. That one counts whatever it
 * is called, and most uses are there.
 */
export async function* codeAround(root: string, path: string, kinds = code) {
  const seen = new Set<string>();
  for (const folder of [nearOf(root, path), root])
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

/** What only runs in a test shows nowhere in the app. */
const tests = /(\.(test|spec)\.[cm]?[jt]sx?$)|(^|\/)__tests__\//;
/** Whatever can be in a class. A name with anything else, such as `md:card`, is several words. */
const WORD = /[^\s"'`(){}[\]<>=;,.:!?+*/|&@#%\\^~$]+/g;
/** Where code puts a text and a value together, as in `card-${size}` and `"card-" + size`. */
const SEAMS = [
  /(?<=([^\s`{}"']+))\$\{/g,
  /\}([^\s`{}"']+)/g,
  /(?<=([^\s"'`]+))["'`][\s)]*\+/g,
  /\+[\s(]*["'`]([^\s"'`]+)/g,
];
/** The same with a value on both sides, such as `${a}-lg-${b}`. */
const BETWEEN = [
  /\}([^\s`{}]+)(?=\$\{)/g,
  /\+[\s(]*["'`]([^\s"'`]+)["'`][\s)]*(?=\+)/g,
];
const textsOf = (source: string, patterns: readonly RegExp[]) =>
  new Set(patterns.flatMap((p) => [...source.matchAll(p)].map((m) => m[1])));
/** They take objects whose keys are classes, which have no quotes. See `class-names.ts`. */
const KEYS = /\b(clsx|cx|cn|classnames|twMerge|twJoin|cva|tv)\s*\(/i;
/**
 * The words that can be in a class. In code they are in a text, so a line without a quote has none.
 * That leaves out most files, as many classes are called like a variable.
 */
function wordsOf(source: string, file: string) {
  const all = () => new Set(source.match(WORD));
  if (/\.(html|mdx)$/.test(file) || KEYS.test(source)) return all();
  const found = new Set<string>();
  for (const line of source.split("\n")) {
    if (!/["'`]/.test(line)) continue;
    // A text can go on in the next line. An apostrophe is no quote.
    const ends = (quote: string) => line.split(quote).length % 2 === 1;
    if (!ends('"') || !ends("`") || /='[^']*$/.test(line)) return all();
    for (const [word] of line.matchAll(WORD)) found.add(word);
  }
  return found;
}
/** A file or folder that changed that recently can change again without another time. */
const FRESH_MS = 50;
/** So many files are read or compiled at once. */
const AT_ONCE = 24;

type Known = {
  stamp: string;
  source: string;
  /** These take a while, and most files are never asked for them. */
  words(): Set<string>;
  /** What code puts together with something else, and what it has between two values. */
  seams(): Set<string>;
  between(): Set<string>;
  /** Only for the files that can name a class somebody asked about. */
  names?: Promise<ClassNames>;
};
type Folder = { stamp: string; folders: string[]; files: string[] };

async function each<T>(all: readonly T[], act: (one: T) => Promise<unknown>) {
  let next = 0;
  const work = async () => {
    while (next < all.length) await act(all[next++]);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
}
function once<T extends object>(make: () => T) {
  let made: T | undefined;
  return () => (made ??= make());
}
const stampOf = async (path: string) => {
  const { mtimeMs, ctimeMs, size } = await stat(path);
  const settled = Date.now() - Math.max(mtimeMs, ctimeMs) > FRESH_MS;
  return { size, stamp: settled ? `${mtimeMs} ${ctimeMs} ${size}` : "" };
};

/**
 * What the code of an app says about classes. Reading and compiling all of it takes seconds, so a
 * file is read again only after it changed. That it did not is asked of the disk every time, which
 * is fast, because an answer must have what was saved a moment ago.
 */
export class ClassIndex {
  private folders = new Map<string, Folder>();
  private files = new Map<string, Known>();
  /** How often a file was compiled, for the tests. */
  compiled = 0;

  constructor(private root: string) {}

  private async folder(path: string) {
    const known = this.folders.get(path);
    const { stamp } = await stampOf(path).catch(() => ({ stamp: "" }));
    if (stamp && known?.stamp === stamp) return known;
    const entries = await readdir(path, { withFileTypes: true }).catch(
      () => [],
    );
    const shown = entries.filter(
      ({ name }) => !name.startsWith(".") && !skipped.has(name),
    );
    const next: Folder = {
      stamp,
      folders: shown.filter((e) => e.isDirectory()).map((e) => e.name),
      files: shown
        .filter((e) => e.isFile() && pages.test(extname(e.name)))
        .map((e) => e.name),
    };
    this.folders.set(path, next);
    return next;
  }
  /** The files below a folder, those that are closer first. */
  private async below(folder: string) {
    const found: string[] = [];
    for (let level = [folder]; level.length && found.length <= FILES; ) {
      const all: Folder[] = [];
      await each([...level.keys()], async (i) => {
        all[i] = await this.folder(level[i]);
      });
      all.forEach(({ files }, i) =>
        found.push(...files.map((name) => join(level[i], name))),
      );
      level = all.flatMap(({ folders }, i) =>
        folders.map((name) => join(level[i], name)),
      );
    }
    return found;
  }
  /** What the files say now, and whether that is not all of the app. */
  private async read(path: string, kinds: RegExp) {
    const near = await this.below(nearOf(this.root, path));
    const all = [...new Set([...near, ...(await this.below(this.root))])]
      .filter((file) => kinds.test(extname(file)))
      .filter((file) => !tests.test(slashes(relative(this.root, file))));
    let partial = all.length >= FILES;
    const read = new Map<string, Known & { source?: string }>();
    await each(all.slice(0, FILES), async (file) => {
      // It can be gone since its folder was read.
      const now = await stampOf(file).catch(() => undefined);
      if (!now) return void this.files.delete(file);
      if (now.size > LARGEST) return void (partial = true);
      const known = this.files.get(file);
      if (now.stamp && known?.stamp === now.stamp)
        return void read.set(file, known);
      const source = await readFile(file, "utf8").catch(() => undefined);
      if (source === undefined) return;
      const next: Known = {
        stamp: now.stamp,
        source,
        words: once(() => wordsOf(source, file)),
        seams: once(() => textsOf(source, SEAMS)),
        between: once(() => textsOf(source, BETWEEN)),
      };
      this.files.set(file, next);
      read.set(file, next);
    });
    // In the order of the files, whichever was read first.
    const files = all.flatMap((file) => {
      const known = read.get(file);
      return known ? [{ file, known }] : [];
    });
    return { files, partial };
  }
  private namesOf(file: string, known: Known) {
    if (!known.names) this.compiled++;
    return (known.names ??= classNamesIn(known.source, file));
  }

  /** What the files name that can name one of the classes. */
  async names(path: string, classes: readonly string[] | undefined) {
    const { files, partial } = await this.read(path, classes ? pages : code);
    const may = classes ? mayName(classes) : mayImport;
    const asked = files.filter(({ known }) => may(known));
    const found: { place: string; names: ClassNames }[] = [];
    await each([...asked.keys()], async (i) => {
      const { file, known } = asked[i];
      found[i] = {
        place: slashes(relative(this.root, file)),
        names: await this.namesOf(file, known),
      };
    });
    return { found, partial };
  }
}
const mayImport = ({ source }: Known) => source.includes(".module.css");
/**
 * Code can have the name, or put it together from its first or its last part: `card-` and `card` of
 * `card-lg`, and `-lg` and `lg`. Those count only where code does that. See `composes`.
 */
function mayName(classes: readonly string[]) {
  const wanted = new Set<string>();
  const starts = new Set<string>();
  for (const name of classes) {
    // Of a name that is several words, any of them will do.
    for (const word of name.match(WORD) ?? []) wanted.add(word);
    for (let at = 1; at < name.length; at++)
      if (/[-_]/.test(name[at - 1]) || /[-_A-Z0-9]/.test(name[at]))
        for (const part of [name.slice(0, at), name.slice(at)])
          starts.add(part);
  }
  const among = (names: Set<string>, source: string, all: () => Set<string>) =>
    [...names].some((name) => source.includes(name) && all().has(name));
  return ({ source, words, seams, between }: Known) =>
    among(wanted, source, words) ||
    among(starts, source, seams) ||
    [...between()].some(
      (text) => /\w/.test(text) && classes.some((c) => c.includes(text)),
    );
}

const indexes = new Map<string, ClassIndex>();
export function indexOf(root: string) {
  const known = indexes.get(root) ?? new ClassIndex(root);
  indexes.set(root, known);
  return known;
}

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
  const push = <T>(all: Record<string, T[]>, name: string, item: T) =>
    void (Object.hasOwn(all, name) ? all[name] : (all[name] = [])).push(item);
  const { found, partial } = await indexOf(root).names(
    path,
    plain ? own : undefined,
  );
  if (partial) uses.partial = true;
  for (const { place, names } of found) {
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
