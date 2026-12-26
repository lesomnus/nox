import { readdir, readFile, stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { dirname, extname, join, relative } from "node:path";
import { moduleOf, type Project } from "../../../tooling/catalog";
import { slashes } from "./components";
import { classesIn, isSheet, sheetImports } from "../src/source/sheet-names";

const skipped = new Set([
  ...["node_modules", "dist", "out", "target", "coverage"],
  "storybook-static",
]);
const FILES = 5000;
const LARGEST = 1_000_000;

/** The files of the app with code, without what tools write. */
async function* codeOf(directory: string): AsyncGenerator<string> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(
    () => [],
  );
  for (const entry of entries) {
    if (entry.name.startsWith(".") || skipped.has(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* codeOf(path);
    else if (entry.isFile() && /^\.[jt]sx?$/.test(extname(path))) yield path;
  }
}

/**
 * The code of the app, starting with the folder of one of its files. That one counts whatever it
 * is called, and most uses are there.
 */
export async function* codeAround(root: string, path: string) {
  const seen = new Set<string>();
  for (const folder of [join(root, dirname(path)), root])
    for await (const file of codeOf(folder)) {
      if (seen.has(file)) continue;
      if (seen.add(file).size > FILES) return;
      yield file;
    }
}

/**
 * Where the classes of a CSS Module are used in the app. Every place in the source counts once,
 * however often it is on the screen.
 */
export async function styleUses(root: string, project: Project, path: string) {
  const classes: Record<string, { path: string; count: number }[]> = {};
  const dynamic: string[] = [];
  for await (const file of codeAround(root, path)) {
    if ((await stat(file)).size > LARGEST) continue;
    const source = await readFile(file, "utf8");
    if (!source.includes(".module.css")) continue;
    const own = slashes(relative(root, file));
    for (const [name, module] of sheetImports(source)) {
      if (moduleOf(project, own, module) !== `/${path}`) continue;
      const counts = new Map<string, number>();
      for (const used of classesIn(source, name))
        counts.set(used, (counts.get(used) ?? 0) + 1);
      for (const [used, count] of counts)
        (Object.hasOwn(classes, used)
          ? classes[used]
          : (classes[used] = [])
        ).push({ path: own, count });
      if (choosesClass(source, name)) dynamic.push(own);
    }
  }
  return { classes, dynamic };
}
/** Whether code decides about a class, such as `styles[size]`, or passes all of them on. */
function choosesClass(source: string, name: string) {
  const own = name.replace(/\$/g, "\\$&");
  const others = new RegExp(
    `(?<![\\w$.])${own}(?![\\w$])(?!\\s*\\.[\\w$]|\\s*\\[\\s*["'][^"'\\n]+["']\\s*\\]|\\s+from\\b)`,
  );
  return others.test(source);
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
