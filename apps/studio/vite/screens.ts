import { existsSync, globSync, readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { posix, resolve, sep } from "node:path";
import type { StudioClient } from "../src/client/client";
import { StudioError } from "../src/client/protocol";
import { isAway, type Unopened } from "../src/client/unopened";
import { formatted } from "./format";
import type { WorkingFiles } from "./preview";
import { isOwnPage } from "./proxy";

const SKIPPED = new Set(["node_modules", "dist", "build"]);
/** The TSX files that match, as paths from the root. */
export const findScreens = (root: string, patterns: readonly string[]) =>
  globSync([...patterns], {
    cwd: root,
    exclude: (name) => SKIPPED.has(name) || /^\.[^./]/.test(name),
  })
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => file.split(sep).join("/"))
    .sort();

const readFolder = (path: string) => {
  try {
    return readdirSync(path);
  } catch {
    return [];
  }
};
const readText = (path: string) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
};

/** The screens this server offers. Every window opens its own, and several can be open at once. */
export class Screens {
  /** The one that was opened last. A new window starts with it. */
  latest: string | undefined;
  /** Why the screen that somebody chose is not the first one. The first window tells about it. */
  private unopened: Unopened | undefined;
  /** Whether a browser could draw a file the last time, with the latest at the end. */
  private drawn = new Map<string, boolean>();

  private constructor(
    private client: StudioClient,
    private files: WorkingFiles,
    private root: string,
    private patterns: readonly string[],
    /** The one that somebody chose for the start. */
    private initial: string | undefined,
  ) {
    client.listen((message) => {
      if (message.type !== "event" || message.event !== "preview.reported")
        return;
      const { document, stage, diagnostics } = message.data;
      const path = client.state?.documents[document]?.path;
      if (path === undefined) return;
      if (stage !== "render" && !diagnostics.length) return;
      this.drawn.delete(path);
      this.drawn.set(path, !diagnostics.length);
    });
  }

  /** Nothing about the files keeps Studio from starting. Without any screen, `latest` is undefined. */
  static async open(
    client: StudioClient,
    files: WorkingFiles,
    root: string,
    path: string | undefined,
    patterns: readonly string[],
  ) {
    const screens = new Screens(client, files, root, patterns, path);
    screens.unopened = (await screens.openAny(path)).problem;
    return screens;
  }

  /** Whether somebody said that a file is a screen, and not only that it could be one. */
  isScreen(path: string) {
    const chosen = this.patterns.filter((pattern) => pattern !== "**/*.tsx");
    return (
      path === this.initial || findScreens(this.root, chosen).includes(path)
    );
  }

  /** The files that show something by themselves, without components of other files. */
  async offered() {
    const { files } = await this.client.call("workspace.list", {});
    const screens = files.filter((f) => f.screen && !f.problem);
    const known = new Set(screens.map((f) => f.path));
    return this.list().filter((path) => known.has(path));
  }

  private list() {
    const files = findScreens(this.root, this.patterns);
    const own = [this.initial, ...files, this.latest];
    return [...new Set(own.filter((path) => path !== undefined))];
  }

  /** Which files are gone. One with the same text that nobody opened is taken for the new name. */
  private async whereAre(paths: readonly string[]) {
    const inside = (path: string) =>
      resolve(this.root, path).startsWith(this.root + sep);
    const known = paths.filter((path) => path.endsWith(".tsx") && inside(path));
    const missing = known.filter((p) => !existsSync(resolve(this.root, p)));
    const renamed: Record<string, string> = {};
    if (!missing.length) return { missing, renamed };
    const documents = Object.values(this.client.state?.documents ?? {});
    const taken = new Set([...documents.map((d) => d.path), ...known]);
    const { files } = await this.client.call("workspace.list", {});
    for (const path of missing) {
      const source = documents.find((d) => d.path === path)?.source;
      if (!source) continue;
      const folder = posix.dirname(path);
      const near = readFolder(resolve(this.root, folder)).map((name) =>
        posix.join(folder, name),
      );
      const found = [...near, ...files.map((f) => f.path)].filter(
        (p) => p.endsWith(".tsx") && !taken.has(p),
      );
      const same = [...new Set(found)].filter(
        (p) => readText(resolve(this.root, p)) === source,
      );
      // Two copies say nothing about which one it is.
      if (same.length === 1) renamed[path] = same[0];
    }
    return { missing, renamed };
  }

  private async open(path: string) {
    // The edit server refuses paths outside the workspace and files that are not TSX.
    const { document } = await this.client.call("document.open", { path });
    if (!document.path.endsWith(".tsx"))
      throw new StudioError("not_a_screen", "Only TSX files can be a screen.");
    const { files } = await this.client.call("workspace.list", {});
    const problem = files.find((f) => f.path === document.path)?.problem;
    if (problem) throw new StudioError("not_a_screen", problem);
    return (this.latest = await this.files.open(document.path));
  }

  /** The files that can be a screen as far as anybody can tell, with the most likely ones first. */
  private async likely() {
    const { files } = await this.client.call("workspace.list", {});
    const known = new Map(files.map((file) => [file.path, file]));
    const good = this.list().filter((path) => !known.get(path)?.problem);
    const isScreen = (path: string) => !!known.get(path)?.screen;
    return [
      ...good.filter(isScreen),
      ...good.filter((path) => !isScreen(path)),
    ];
  }

  /**
   * Opens a file, or else another one, and tells why the first did not open: the one that somebody
   * chose for the start, then what could be drawn, and last what could not. It fails only if the
   * edit server does not answer. `others` come before what the project has, and those in `not` did
   * not work for the window that asks.
   */
  private async openAny(
    path: string | undefined,
    others: readonly string[] = [],
    not: readonly string[] = [],
  ): Promise<{ current?: string; problem?: Unopened }> {
    let problem: Unopened | undefined;
    const tried = new Set(not);
    const attempt = async (path: string | undefined) => {
      if (path === undefined || tried.has(path)) return undefined;
      tried.add(path);
      try {
        return await this.open(path);
      } catch (e) {
        const { code = "failed", message } = e as Partial<StudioError>;
        if (isAway(code)) throw e;
        problem ??= {
          path,
          code,
          message: message || "This file cannot be opened.",
        };
        return undefined;
      }
    };
    const wanted = path ?? this.latest;
    const first = await attempt(wanted);
    if (first) return { current: first };
    // Only what somebody had open is worth a word.
    const about = problem;
    if (about?.code === "document_missing") {
      const { renamed } = await this.whereAre([about.path]);
      const current = await attempt(renamed[about.path]);
      if (current) return { current, problem: { ...about, renamed: current } };
    }
    const drawn = [...this.drawn].flatMap(([path, ran]) => (ran ? path : []));
    const next = [
      ...drawn.reverse(),
      this.latest,
      ...others,
      ...(await this.likely()),
    ];
    const fails = (path: string | undefined) =>
      path !== undefined && this.drawn.get(path) === false;
    for (const path of [
      this.initial,
      ...next.filter((path) => !fails(path)),
      ...next.filter(fails),
    ]) {
      const current = await attempt(path);
      if (current) return { current, problem: about };
    }
    this.latest = undefined;
    return { problem: about };
  }

  /**
   * `GET` lists the screens. With `?of=<path>&of=…` it also tells which of those files are gone.
   * `POST {path}` opens any TSX file the edit server accepts, for the window that asks. The answer
   * has its path and its first version. With `instead`, a list of other paths, it opens one of
   * those or of the project if the first does not open, and `problem` says why. There is no
   * `current` if the project has no screen.
   */
  async handle(req: IncomingMessage, res: ServerResponse) {
    const answer = (status: number, body: object) =>
      void res
        .writeHead(status, { "content-type": "application/json" })
        .end(JSON.stringify(body));
    if (req.method === "GET") {
      const { searchParams } = new URL(req.url ?? "", "http://studio");
      return answer(200, {
        current: this.latest,
        screens: this.list(),
        ...(await this.whereAre(searchParams.getAll("of").slice(0, 50)).catch(
          () => ({}),
        )),
      });
    }
    if (
      req.method !== "POST" ||
      req.headers["content-type"] !== "application/json" ||
      !isOwnPage(req)
    ) {
      res.writeHead(403).end();
      return;
    }
    try {
      const { path, instead, not = [] } = await readBody(req, 16_384);
      const isPaths = (value: unknown): value is string[] =>
        Array.isArray(value) && value.every((p) => typeof p === "string");
      if (instead === undefined && typeof path === "string") {
        const current = await this.open(path);
        const version = this.files.version(current, null);
        return answer(200, { current, version });
      }
      if (
        !isPaths(instead) ||
        !isPaths(not) ||
        !(path === undefined || typeof path === "string")
      )
        throw new Error("Invalid request");
      const { current, problem } = await this.openAny(path, instead, not);
      const said = problem ?? (path === undefined ? this.unopened : undefined);
      this.unopened = undefined;
      answer(200, {
        current,
        version: current && this.files.version(current, null),
        problem: said,
      });
    } catch (e) {
      const { code = "failed", message } = e as Partial<StudioError>;
      answer(isAway(code) ? 503 : 400, {
        code,
        message: message || "This file cannot be opened.",
      });
    }
  }
}

/** `POST {path, source}` answers with the source the way the formatter of the app writes it. */
export async function handleFormat(
  req: IncomingMessage,
  res: ServerResponse,
  root: string,
) {
  if (
    req.method !== "POST" ||
    req.headers["content-type"] !== "application/json" ||
    !isOwnPage(req)
  )
    return void res.writeHead(403).end();
  try {
    const { path, source } = await readBody(req, 100_000);
    if (typeof path !== "string" || typeof source !== "string")
      throw new Error("Invalid request");
    if (!path.endsWith(".tsx") || path.split(/[\\/]/).includes(".."))
      throw new Error("Invalid request");
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ source: await formatted(root, path, source) }));
  } catch {
    res.writeHead(400).end("Invalid request");
  }
}

async function readBody(req: IncomingMessage, limit: number) {
  let body = "";
  for await (const part of req) {
    body += part;
    if (body.length > limit) throw new Error("Invalid request");
  }
  return JSON.parse(body) as Record<string, unknown>;
}
