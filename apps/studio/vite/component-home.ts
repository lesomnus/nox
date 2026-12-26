import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { join, relative, resolve, sep } from "node:path";
import { moduleOf, type Project } from "../../../tooling/catalog";
import { slashes } from "./components";
import { codeAround } from "./style-uses";

/** Where the code of a component is, and the name that its file exports it by. */
export type Home = { path: string; name: string };
type Named = { imported: string; local: string };
type Statement = {
  kind: "import" | "export";
  from?: string;
  names: Named[];
  /** `import * as UI`, or `export *` without a name. */
  all?: string;
};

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

/** How often a file renders a component that it calls by this name. */
export function tagsOf(source: string, name: string) {
  const own = name.replace(/[$.]/g, "\\$&");
  // `useState<Card>()` is no element.
  const tag = new RegExp(`(?<![\\w$)])<${own}(?=[\\s/>])`, "g");
  return [...withoutComments(source).matchAll(tag)].length;
}

/** Finds components of the app by the way its files import them. */
export class Homes {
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

  /** The file that an import means, or nothing if it is not one of the app. */
  private fileOf(from: string, specifier: string) {
    const module = moduleOf(this.project, from, specifier);
    if (!module.startsWith("/")) return;
    const path = module.slice(1);
    const names = path ? [path, `${path}/index`] : ["index"];
    const found = names.flatMap((name) =>
      ["tsx", "ts", "jsx", "js"].map((end) => `${name}.${end}`),
    );
    return found.find((p) => existsSync(join(this.root, p)));
  }

  /** Follows an exported name to the file that declares it. */
  private async declared(
    path: string,
    name: string,
    depth = DEPTH,
  ): Promise<Home | undefined> {
    const source = await this.read(path);
    if (source === undefined || !depth) return;
    const all = statementsOf(source);
    for (const { kind, from, names, all: whole } of all) {
      if (kind !== "export") continue;
      const own = names.find((n) => n.local === name);
      if (own) {
        // Passed on in the same statement, or imported before.
        if (from !== undefined) return this.next(path, from, own, depth);
        const home = await this.imported(path, own.imported, depth);
        return home === null ? { path, name } : home;
      }
      if (from === undefined || whole !== "" || name === "default") continue;
      const file = this.fileOf(path, from);
      const home = file && (await this.declared(file, name, depth - 1));
      if (home && (await this.exports(home))) return home;
    }
    return { path, name };
  }
  private next(from: string, module: string, name: Named, depth: number) {
    const file = this.fileOf(from, module);
    return file ? this.declared(file, name.imported, depth - 1) : undefined;
  }
  /** Whether a file has an export of this name, for `export *`, which does not tell. */
  private async exports({ path, name }: Home) {
    const source = withoutComments((await this.read(path)) ?? "");
    const own = name.replace(/\$/g, "\\$");
    return (
      new RegExp(
        `\\bexport\\s+(?:default\\s+)?(?:async\\s+)?(?:function|const|let|var|class)\\s+${own}(?![\\w$])`,
      ).test(source) ||
      statementsOf(source).some(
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
    const source = await this.read(path);
    const [first, member] = local.split(".");
    for (const { kind, from, names, all } of statementsOf(source ?? "")) {
      if (kind !== "import" || from === undefined) continue;
      if (member !== undefined && all === first) {
        const file = this.fileOf(path, from);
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

  /** The files that render a component, and how often each does. */
  async uses(home: Home) {
    const found: { path: string; count: number }[] = [];
    for await (const file of codeAround(this.root, home.path)) {
      const path = slashes(relative(this.root, file));
      if (path === home.path) continue;
      const count = await this.usesIn(path, home);
      if (count) found.push({ path, count });
    }
    return found;
  }
  private async usesIn(path: string, home: Home) {
    const source = await this.read(path);
    if (!source?.includes("<")) return 0;
    let count = 0;
    for (const { kind, from, names, all } of statementsOf(source)) {
      if (kind !== "import" || from === undefined) continue;
      const known = names.map((n) => n.local);
      if (all) known.push(`${all}.${home.name}`);
      for (const name of known) {
        const tags = /^[A-Z]/.test(name) || all ? tagsOf(source, name) : 0;
        if (!tags) continue;
        const own = await this.of(path, name);
        if (own?.path === home.path && own.name === home.name) count += tags;
      }
    }
    return count;
  }
}

/**
 * `?file=<path>&name=<tag>` answers with the `Home` of a component that a file imports.
 * `?path=<path>&export=<name>&export=…` answers with the files that use one.
 */
export async function handleComponents(
  url: string | undefined,
  res: ServerResponse,
  root: string,
  project: Project,
) {
  const query = new URL(url ?? "", "http://localhost").searchParams;
  const path = query.get("file") ?? query.get("path") ?? "";
  const inside = resolve(root, path).startsWith(resolve(root) + sep);
  if (!path.endsWith(".tsx") || !inside)
    return void res.writeHead(400).end("Invalid request");
  const homes = new Homes(root, project);
  const answer = query.has("file")
    ? { home: await homes.of(path, query.get("name") ?? "") }
    : {
        uses: (
          await Promise.all(
            query
              .getAll("export")
              .slice(0, 5)
              .map((name) => homes.uses({ path, name })),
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
