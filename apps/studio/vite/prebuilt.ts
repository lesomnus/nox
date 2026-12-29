import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { normalizePath } from "vite";
import { packageRoot, studioRoot } from "./config";
import type { Log } from "./edit-server";

/** Where the browser gets the page of Studio from. Frames have no access to it. */
export const PAGE = "/__nox/page/";
const PLACE = "<!-- The page of Studio. -->";
type Part = "page" | "frame" | "nox";
/** What each part is made of, from the root of the repository. */
const SOURCES: Record<Part, string[]> = {
  page: ["apps/studio/src", "tooling/catalog", "src"],
  frame: ["apps/studio/src", "tooling/catalog", "src/primitives"],
  nox: ["src", "vite.config.ts"],
};
const COMMON = ["package-lock.json", "apps/studio/vite/build-part.mjs"];
const cache = join(packageRoot, "node_modules/.cache/nox-studio");
const DAY = 86_400_000;
/** The package has the page, and no sources to build one from. */
const shipped = (part: Part) => join(studioRoot, part);
const isRepository = !existsSync(shipped("page"));

/** Changes with every file that a part is made of. */
function stampOf(part: Part) {
  const hash = createHash("sha256");
  for (const source of [...SOURCES[part], ...COMMON]) {
    const path = join(packageRoot, source);
    const files = statSync(path).isDirectory()
      ? globSync("**/*", { cwd: path }).map((file) => join(path, file))
      : [path];
    for (const file of files.sort()) {
      if (/\.test\.tsx?$/.test(file)) continue;
      const { mtimeMs, size } = statSync(file);
      hash.update(`${file} ${mtimeMs} ${size}\n`);
    }
  }
  return hash.digest("hex").slice(0, 16);
}

/** Builds a part unless that was done, and returns its directory. */
async function prebuild(part: Part, log: Log) {
  const directory = join(cache, `${part}-${stampOf(part)}`);
  if (existsSync(directory)) return directory;
  const what = { page: "Studio", frame: "the canvas", nox: "Nox" }[part];
  log.info(`Building ${what}, which has changed. The next start is faster.`);
  await mkdir(cache, { recursive: true });
  await promisify(execFile)(
    process.execPath,
    [
      fileURLToPath(new URL("build-part.mjs", import.meta.url)),
      part,
      directory,
    ],
    { env: { ...process.env, NODE_ENV: "production" } },
  );
  // Another Studio may still use one of an hour ago.
  for (const name of await readdir(cache)) {
    const path = join(cache, name);
    if (!name.startsWith(`${part}-`) || path === directory) continue;
    const { mtimeMs } = await stat(path).catch(() => ({ mtimeMs: Infinity }));
    if (Date.now() - mtimeMs > DAY)
      await rm(path, { recursive: true, force: true });
  }
  return directory;
}
/** For the tests, so that none of them waits. */
export const prebuildAll = (log: Log) =>
  Promise.all(
    (["page", "frame", "nox"] as const).map((part) => prebuild(part, log)),
  );

const types: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".svg": "image/svg+xml",
};
type Manifest = Record<
  string,
  { file: string; css?: string[]; isEntry?: boolean }
>;

/**
 * Studio as a few files instead of hundreds of modules, and the same for Nox in this repository. A
 * browser asks for each module on its own, which takes many seconds on a busy machine. Without
 * them, or once a source has changed, everything comes from the sources.
 */
export class Prebuilt {
  /** The page from before a source changed. */
  private before: string | undefined;
  private constructor(
    private page?: string,
    private frame?: string,
    private nox?: string,
  ) {}

  /** `ownNox` is for the screens of this repository. Those of an app import the Nox of the app. */
  static async open(log: Log, ownNox = false) {
    if (process.env.NOX_STUDIO_SOURCE) return new Prebuilt();
    if (!isRepository) return new Prebuilt(shipped("page"), shipped("frame"));
    const build = (part: Part) =>
      prebuild(part, log).catch((e: Error) => {
        log.error(`${e.message}\nStudio starts from its sources instead.`);
        return undefined;
      });
    const [page, frame, nox] = await Promise.all([
      build("page"),
      build("frame"),
      ownNox ? build("nox") : undefined,
    ]);
    return new Prebuilt(page, frame, nox);
  }

  /** The directories to watch for changes. */
  get sources() {
    const parts: Part[] = [];
    if (isRepository && this.page) parts.push("page");
    if (isRepository && this.frame) parts.push("frame");
    if (this.nox) parts.push("nox");
    return [...new Set(parts.flatMap((p) => SOURCES[p]))].map((path) =>
      join(packageRoot, path),
    );
  }

  /** A file has changed. Returns whether pages have to load again, from the sources. */
  outdated(file: string) {
    const isIn = (part: Part) =>
      SOURCES[part].some((source) => {
        const path = normalizePath(join(packageRoot, source));
        return file === path || file.startsWith(path + "/");
      });
    if (!isRepository || /\.test\.tsx?$/.test(file)) return false;
    const page = this.page && isIn("page");
    const frame = this.frame && isIn("frame");
    const nox = this.nox && isIn("nox");
    if (page) [this.before, this.page] = [this.page, undefined];
    if (frame) this.frame = undefined;
    if (nox) this.nox = undefined;
    return !!(page || frame || nox);
  }

  /** The file that an import of Nox means. */
  resolve(id: string) {
    if (!this.nox || !/^@lesomnus\/nox(\/|$)/.test(id)) return;
    const name = id.slice("@lesomnus/nox".length + 1) || "index";
    const file = name === "styles.css" ? "style.css" : `${name}.js`;
    const path = join(this.nox, file);
    return existsSync(path) ? normalizePath(path) : undefined;
  }

  /** A file that a frame runs besides the screen, by its name in `src/frame`. */
  ofFrame(name: "start.ts" | "main.tsx" | "jsx-dev-runtime.ts") {
    return normalizePath(
      this.frame
        ? join(this.frame, name.replace(/\.tsx?$/, ".js"))
        : join(studioRoot, "src/frame", name),
    );
  }

  /**
   * The path of a file that belongs to the part in the frames, if an import or the address that
   * `urlOf` makes of it means one. Vite would give it a version, as it does for all that is
   * installed. A browser never asks for such a file again, but what this one imports can change,
   * such as the setup of the app.
   */
  inFrame(id: string, importer: string | undefined, root: string) {
    if (!this.frame) return;
    const frame = normalizePath(this.frame) + "/";
    const own = id.startsWith("./") && importer?.startsWith(frame);
    if (!own && !id.includes(`/${basename(this.frame)}/`)) return;
    const [path] = decodeURI(id).split("?");
    const full = own
      ? frame + path.slice(2)
      : [path, path.replace(/^\/@fs/, ""), normalizePath(root) + path].find(
          (path) => path.startsWith(frame),
        );
    if (full && existsSync(full)) return full;
  }

  /** Takes the first module out of the document of Studio. */
  withoutSources(html: string) {
    if (!this.page) return html;
    return html.replace(
      /<script\s+type="module"\s+src="\/src\/main\.tsx"[^>]*><\/script>/,
      PLACE,
    );
  }
  /** Puts the page in its place. */
  withPage(html: string) {
    if (!this.page || !html.includes(PLACE)) return html;
    const manifest: Manifest = JSON.parse(
      readFileSync(join(this.page, "manifest.json"), "utf8"),
    );
    const { file, css = [] } = Object.values(manifest).find((e) => e.isEntry)!;
    // Vite gives each module its connection, and this is no module of Vite's.
    const tags = [
      ...css.map(
        (path) =>
          `<link rel="stylesheet" href="${PAGE}${path}" onerror="__noxBoot.failed()" />`,
      ),
      `<script type="module">import { createHotContext } from "/@vite/client"; globalThis.__noxHot = createHotContext("${PAGE}");</script>`,
      `<script type="module" src="${PAGE}${file}" onerror="__noxBoot.failed()"></script>`,
    ];
    return html.replace(PLACE, () => tags.join("\n    "));
  }

  async serve(req: IncomingMessage, res: ServerResponse) {
    const name = /^\/(assets\/[\w.-]+)(\?|$)/.exec(req.url ?? "")?.[1];
    const type = types[extname(name ?? "")];
    // A page that was loaded before a source changed may still ask for the rest.
    const directory = this.page ?? this.before;
    if (!name || !type || !directory) return void res.writeHead(404).end();
    try {
      const content = await readFile(join(directory, name));
      res
        .writeHead(200, {
          "content-type": type,
          // The name has a hash of the content.
          "cache-control": "max-age=31536000, immutable",
        })
        .end(content);
    } catch {
      res.writeHead(404).end();
    }
  }
}
