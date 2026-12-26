import { globSync } from "node:fs";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { sep } from "node:path";
import type { StudioClient } from "../src/client/client";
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

export type Screen = { document: string; path: string };

/** The screen every page of this server shows, and the ones it offers. */
export class Screens {
  /** Tells the pages that the dev server was started again. */
  readonly run = randomUUID();
  /** Nobody has chosen a screen in this run. */
  untouched = true;

  private constructor(
    private client: StudioClient,
    private root: string,
    private patterns: readonly string[],
    private initial: string,
    public current: Screen,
  ) {}

  static async open(
    client: StudioClient,
    root: string,
    path: string,
    patterns: readonly string[],
  ) {
    const { document } = await client.call("document.open", { path });
    const screen = { document: document.id, path: document.path };
    return new Screens(client, root, patterns, document.path, screen);
  }

  private list() {
    const files = findScreens(this.root, this.patterns);
    return [...new Set([this.initial, ...files, this.current.path])];
  }

  /** One screen is opened after the other, so that every page hears of the last one last. */
  private turn: Promise<unknown> = Promise.resolve();
  private async open(path: string, changed: () => Promise<void>) {
    // The edit server refuses paths outside the workspace and files that are not TSX.
    const { document } = await this.client.call("document.open", { path });
    if (document.path !== this.current.path) {
      const { files } = await this.client.call("workspace.list", {});
      const problem = files.find((f) => f.path === document.path)?.problem;
      if (problem) throw new Error(problem);
      this.current = { document: document.id, path: document.path };
      this.untouched = false;
      await changed();
    }
    this.untouched = false;
    return document.path;
  }

  /**
   * `GET` lists the screens. `POST {path}` opens any TSX file the edit server accepts, and with
   * `again` only if nobody opened one since the start.
   */
  async handle(
    req: IncomingMessage,
    res: ServerResponse,
    changed: () => Promise<void>,
  ) {
    if (req.method === "GET") {
      const answer = { current: this.current.path, screens: this.list() };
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
      const { path, again } = await readRequest(req);
      const opened = this.turn.then(() =>
        // A page that was open before a restart asks for its screen. Another one may be faster.
        again && !this.untouched ? this.current.path : this.open(path, changed),
      );
      this.turn = opened.catch(() => {});
      const current = await opened;
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ current }));
    } catch (e) {
      res
        .writeHead(400)
        .end(e instanceof Error ? e.message : "This file cannot be opened.");
    }
  }
}

async function readRequest(req: IncomingMessage) {
  let body = "";
  for await (const part of req) {
    body += part;
    if (body.length > 4096) throw new Error("Invalid request");
  }
  const { path, again } = JSON.parse(body);
  if (typeof path !== "string") throw new Error("Invalid request");
  return { path, again: again === true };
}
