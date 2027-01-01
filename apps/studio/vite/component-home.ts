import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { join, relative, resolve, sep } from "node:path";
import { moduleOf, type Project } from "../../../tooling/catalog";
import { slashes } from "./components";
import { codeAround } from "./style-uses";

/** Where the code of a component is, and the name that its file exports it by. */
export type Home = { path: string; name: string };
export type Uses = { path: string; count: number; name: string };
type Named = { imported: string; local: string };
type Statement = {
  kind: "import" | "export";
  from?: string;
  names: Named[];
  /** `import * as UI`, or `export *` without a name. */
  all?: string;
};

/** What of a file matters here. It is read again only if the file changes. */
type Digest = {
  stamp: string;
  statements: Statement[];
  tags: Tags;
  /** The modules that it imports without names, or later. */
  loads: readonly string[];
  /** It starts an app. */
  starts: boolean;
};
type Tags = ReadonlyMap<string, number>;
declare global {
  var __noxDigests: Map<string, Digest> | undefined;
}
/** Vite loads this module again when it starts again, and the one before stays in memory. */
const digests = (globalThis.__noxDigests ??= new Map());
/** How many files are read at once. */
const AT_ONCE = 64;
const DIGESTS = 10_000;
const LARGEST = 1_000_000;
/** Barrels that lead to each other in a circle end somewhere. */
const DEPTH = 8;

const withoutComments = (source: string) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, (text) => text.replace(/[^\n]/g, " "))
    .replace(/^\s*\/\/.*$/gm, "");
const statement =
  /(?:^|[;\n])\s*(import|export)\s+(?!type\b(?!\s*,|\s+from))((?:[\w$]+\s*,?\s*)?(?:\*(?:\s*as\s+[\w$]+)?|\{[^}]*\})?)\s*(?:from\s*(["'])(.+?)\3)?/g;

/** What a file imports and passes on, without types. */
export function statementsOf(source: string): Statement[] {
  const found: Statement[] = [];
  for (const [, kind, clause, , from] of withoutComments(source).matchAll(
    statement,
  )) {
    if (from === undefined && !(kind === "export" && clause.includes("{")))
      continue;
    const names = (/\{([^}]*)\}/.exec(clause)?.[1] ?? "")
      .split(",")
      .flatMap((part): Named[] => {
        const [, type, first, , second] =
          /^\s*(type\s+(?!as\b))?([\w$]+)(\s+as\s+([\w$]+))?\s*$/.exec(part) ??
          [];
        return !first || type
          ? []
          : [{ imported: first, local: second ?? first }];
      });
    const [, own] = /^([\w$]+)/.exec(clause) ?? [];
    if (own && kind === "import")
      names.unshift({ imported: "default", local: own });
    const all = /\*(?:\s*as\s+([\w$]+))?/.exec(clause);
    found.push({
      kind: kind as Statement["kind"],
      ...(from !== undefined && { from }),
      names,
      ...(all && { all: all[1] ?? "" }),
    });
  }
  return found;
}

/** Code that starts an app, or a router of its own. */
export const STARTS =
  /\b(?:create(?:Browser|Hash)Router|createRoot|hydrateRoot)\s*\(/;
/** `import "./app.css"` and `import("./page")`. */
const loadsOf = (source: string) =>
  [
    ...withoutComments(source).matchAll(
      /(?<![\w$.])import\s*(?:\(\s*)?(["'])([^"'\n]+)\1/g,
    ),
  ].map(([, , from]) => from);

/** How often a file renders each component, by what it calls them. */
export function tagsOf(source: string): Tags {
  const found = new Map<string, number>();
  // `useState<Card>()` is no element.
  for (const [, name] of withoutComments(source).matchAll(
    /(?<![\w$)])<([A-Za-z_$][\w$.]*)(?=[\s/>])/g,
  ))
    found.set(name, (found.get(name) ?? 0) + 1);
  return found;
}

/** Finds components of the app by the way its files import them. */
export class Homes {
  private digests = new Map<string, Promise<Digest | undefined>>();
  private exported = new Map<string, Promise<boolean>>();
  private sources = new Map<string, Promise<string | undefined>>();
  constructor(
    private root: string,
    private project: Project,
  ) {}

  private read(path: string) {
    let source = this.sources.get(path);
    if (!source) {
      const file = join(this.root, path);
      source = stat(file).then(
        ({ size }) => (size > LARGEST ? undefined : readFile(file, "utf8")),
        () => undefined,
      );
      this.sources.set(path, source);
    }
    return source;
  }

  /** Every use leads to the same few files, so an answer looks at each only once. */
  private digest(path: string) {
    let digest = this.digests.get(path);
    if (!digest) this.digests.set(path, (digest = this.digested(path)));
    return digest;
  }
  private async digested(path: string): Promise<Digest | undefined> {
    const file = join(this.root, path);
    const { size, mtimeMs } = (await stat(file).catch(() => {})) ?? {};
    if (size === undefined || size > LARGEST) return;
    const stamp = `${size} ${mtimeMs}`;
    const known = digests.get(file);
    if (known?.stamp === stamp) return known;
    const source = await readFile(file, "utf8").catch(() => "");
    // A part of a text keeps all of it in memory, and this stays for every file of the app.
    const next = structuredClone({
      stamp,
      statements: /import|export/.test(source) ? statementsOf(source) : [],
      tags: tagsOf(source),
      loads: /import/.test(source) ? loadsOf(source) : [],
      starts: STARTS.test(source),
    });
    if (digests.size >= DIGESTS) digests.clear();
    digests.set(file, next);
    return next;
  }

  /** Everything that a file imports by name, with where that is if it is in the app. */
  async imports(path: string) {
    const { statements = [] } = (await this.digest(path)) ?? {};
    return Promise.all(
      statements
        .filter((s) => s.kind === "import")
        .flatMap(({ from, names }) =>
          names.map(async ({ local }) => ({
            from: from!,
            name: local,
            home: await this.of(path, local),
          })),
        ),
    );
  }

  /** The file that an import means, or nothing if it is not one of the app. */
  at(from: string, specifier: string) {
    const module = moduleOf(this.project, from, specifier);
    if (!module.startsWith("/")) return;
    const path = module.slice(1);
    const names = path ? [path, `${path}/index`] : ["index"];
    const found = names.flatMap((name) =>
      ["tsx", "ts", "jsx", "js"].map((end) => `${name}.${end}`),
    );
    return found.find((p) => existsSync(join(this.root, p)));
  }

  /** Whether a file starts an app. */
  async starts(path: string) {
    return !!(await this.digest(path))?.starts;
  }
  /** These files of the app and all that they lead to. */
  async reachedFrom(paths: readonly string[]) {
    const found = new Set(paths);
    for (let next = [...found]; next.length; ) {
      const digests = await Promise.all(next.map((p) => this.digest(p)));
      const more = digests.flatMap((digest, i) =>
        [
          ...(digest?.statements ?? []).flatMap(({ from }) => from ?? []),
          ...(digest?.loads ?? []),
        ].flatMap((from) => this.at(next[i], from) ?? []),
      );
      next = [...new Set(more)].filter((path) => !found.has(path));
      for (const path of next) found.add(path);
    }
    return found;
  }

  /** Follows an exported name to the file that declares it. */
  private async declared(
    path: string,
    name: string,
    depth = DEPTH,
  ): Promise<Home | undefined> {
    const file = await this.digest(path);
    if (!file || !depth) return;
    for (const { kind, from, names, all: whole } of file.statements) {
      if (kind !== "export") continue;
      const own = names.find((n) => n.local === name);
      if (own) {
        // Passed on in the same statement, or imported before.
        if (from !== undefined) return this.next(path, from, own, depth);
        const home = await this.imported(path, own.imported, depth);
        return home === null ? { path, name } : home;
      }
      if (from === undefined || whole !== "" || name === "default") continue;
      const file = this.at(path, from);
      const home = file && (await this.declared(file, name, depth - 1));
      if (home && (await this.exports(home))) return home;
    }
    return { path, name };
  }
  private next(from: string, module: string, name: Named, depth: number) {
    const file = this.at(from, module);
    return file ? this.declared(file, name.imported, depth - 1) : undefined;
  }
  /** Whether a file has an export of this name, for `export *`, which does not tell. */
  private exports(home: Home) {
    const key = `${home.path} ${home.name}`;
    let known = this.exported.get(key);
    if (!known) this.exported.set(key, (known = this.hasExport(home)));
    return known;
  }
  private async hasExport({ path, name }: Home) {
    const source = withoutComments((await this.read(path)) ?? "");
    const own = name.replace(/\$/g, "\\$");
    return (
      new RegExp(
        `\\bexport\\s+(?:default\\s+)?(?:async\\s+)?(?:function|const|let|var|class)\\s+${own}(?![\\w$])`,
      ).test(source) ||
      ((await this.digest(path))?.statements ?? []).some(
        (s) => s.kind === "export" && s.names.some((n) => n.local === name),
      )
    );
  }

  /** The same for a name that a file imports. Null if it does not import it. */
  private async imported(
    path: string,
    local: string,
    depth = DEPTH,
  ): Promise<Home | undefined | null> {
    const { statements = [] } = (await this.digest(path)) ?? {};
    const [first, member] = local.split(".");
    for (const { kind, from, names, all } of statements) {
      if (kind !== "import" || from === undefined) continue;
      if (member !== undefined && all === first) {
        const file = this.at(path, from);
        return file ? this.declared(file, member, depth - 1) : undefined;
      }
      const own = names.find((n) => n.local === local);
      if (own) return this.next(path, from, own, depth);
    }
    return null;
  }

  /** Where the component is that a file calls `name`. */
  async of(path: string, name: string) {
    return (await this.imported(path, name)) ?? undefined;
  }

  /**
   * The files that render a component, how often each does, and what they call it. With `near`, one
   * is enough, and these files are looked at first.
   */
  async uses(home: Home, near?: readonly string[]) {
    const found: Uses[] = [];
    const look = async (paths: readonly string[]) => {
      const uses = await Promise.all(paths.map((p) => this.usesIn(p, home)));
      found.push(...uses.filter((use) => use !== undefined));
      return near !== undefined && found.length > 0;
    };
    const others = (near ?? []).filter((path) => path !== home.path);
    if (await look(others)) return found;
    let next: string[] = [];
    for await (const file of codeAround(this.root, home.path)) {
      const path = slashes(relative(this.root, file));
      if (path === home.path || others.includes(path)) continue;
      if (next.push(path) < AT_ONCE) continue;
      if (await look(next)) return found;
      next = [];
    }
    await look(next);
    return found;
  }
  private async usesIn(path: string, home: Home): Promise<Uses | undefined> {
    const { statements = [], tags } = (await this.digest(path)) ?? {};
    if (!tags?.size) return;
    let count = 0;
    let called: string | undefined;
    for (const { kind, from, names, all } of statements) {
      if (kind !== "import" || from === undefined) continue;
      const known = names.map((n) => n.local);
      if (all) known.push(`${all}.${home.name}`);
      for (const name of known) {
        const own = /^[A-Z]/.test(name) || all ? tags.get(name) : 0;
        if (!own) continue;
        const of = await this.of(path, name);
        if (of?.path !== home.path || of.name !== home.name) continue;
        count += own;
        called ??= name;
      }
    }
    return called === undefined ? undefined : { path, count, name: called };
  }
}

/**
 * `?file=<path>&name=<tag>` answers with the `Home` of a component that a file imports.
 * `?path=<path>&export=<name>&export=…` answers with the files that use one. With `&near=<path>` a
 * single one is enough, and the answer only has `screen` if the file is one of the app's screens.
 */
export async function handleComponents(
  url: string | undefined,
  res: ServerResponse,
  root: string,
  project: Project,
  isScreen: (path: string) => boolean,
) {
  const query = new URL(url ?? "", "http://localhost").searchParams;
  const path = query.get("file") ?? query.get("path") ?? "";
  const isInside = (path: string) =>
    path.endsWith(".tsx") &&
    resolve(root, path).startsWith(resolve(root) + sep);
  if (!isInside(path)) return void res.writeHead(400).end("Invalid request");
  const homes = new Homes(root, project);
  const near = query.has("near")
    ? query.getAll("near").filter(isInside).slice(0, 9)
    : undefined;
  const answer = query.has("file")
    ? { home: await homes.of(path, query.get("name") ?? "") }
    : {
        ...(near && isScreen(path) && { screen: true }),
        uses: (
          await Promise.all(
            query
              .getAll("export")
              .slice(0, 5)
              .map((name) => homes.uses({ path, name }, near)),
          )
        ).flat(),
      };
  res
    .writeHead(200, {
      "content-type": "application/json",
      "cache-control": "no-store",
    })
    .end(JSON.stringify(answer));
}
