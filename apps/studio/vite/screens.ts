import { globSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { sep } from "node:path";
import type { StudioClient } from "../src/client/client";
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

/** The screens this server offers. Every window opens its own, and several can be open at once. */
export class Screens {
  private constructor(
    private client: StudioClient,
    private files: WorkingFiles,
    private root: string,
    private patterns: readonly string[],
    private initial: string,
    /** The one that was opened last. A new window starts with it. */
    public latest: string,
  ) {}

  static async open(
    client: StudioClient,
    files: WorkingFiles,
    root: string,
    path: string,
    patterns: readonly string[],
  ) {
    const first = await files.open(path);
    return new Screens(client, files, root, patterns, first, first);
  }

  private list() {
    const files = findScreens(this.root, this.patterns);
    return [...new Set([this.initial, ...files, this.latest])];
  }

  private async open(path: string) {
    // The edit server refuses paths outside the workspace and files that are not TSX.
    const { document } = await this.client.call("document.open", { path });
    if (!document.path.endsWith(".tsx"))
      throw new Error("Only TSX files can be a screen.");
    const { files } = await this.client.call("workspace.list", {});
    const problem = files.find((f) => f.path === document.path)?.problem;
    if (problem) throw new Error(problem);
    return (this.latest = await this.files.open(document.path));
  }

  /**
   * `GET` lists the screens. `POST {path}` opens any TSX file the edit server accepts, for the window
   * that asks. The answer has its path and its first version.
   */
  async handle(req: IncomingMessage, res: ServerResponse) {
    if (req.method === "GET") {
      const answer = { current: this.latest, screens: this.list() };
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify(answer));
      return;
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
      const { path } = await readBody(req, 4096);
      if (typeof path !== "string") throw new Error("Invalid request");
      const current = await this.open(path);
      const version = this.files.version(current, null);
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ current, version }));
    } catch (e) {
      res
        .writeHead(400)
        .end(e instanceof Error ? e.message : "This file cannot be opened.");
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
