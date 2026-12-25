import { readdirSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { relative, resolve, sep } from "node:path";
import type { StudioClient } from "../src/client/client";
import { isOwnPage } from "./proxy";

export type Screen = { document: string; path: string };

/** The screen every page of this server shows, and the ones it offers. */
export class Screens {
  private constructor(
    private client: StudioClient,
    private root: string,
    private examples: string | undefined,
    private initial: string,
    public current: Screen,
  ) {}

  static async open(
    client: StudioClient,
    root: string,
    path: string,
    examples?: string,
  ) {
    const { document } = await client.call("document.open", { path });
    const screen = { document: document.id, path: document.path };
    return new Screens(client, root, examples, document.path, screen);
  }

  private list() {
    const { examples, root } = this;
    const files = examples
      ? readdirSync(examples)
          .filter((file) => file.endsWith(".tsx"))
          .map((file) =>
            relative(root, resolve(examples, file)).split(sep).join("/"),
          )
      : [];
    return [...new Set([this.initial, ...files, this.current.path])];
  }

  /** `GET` lists the screens. `POST {path}` opens any TSX file the edit server accepts. */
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
      const path = await readPath(req);
      // The edit server refuses paths outside the workspace and files that are not TSX.
      const { document } = await this.client.call("document.open", { path });
      if (document.path !== this.current.path) {
        const { files } = await this.client.call("workspace.list", {});
        const problem = files.find((f) => f.path === document.path)?.problem;
        if (problem) throw new Error(problem);
        this.current = { document: document.id, path: document.path };
        await changed();
      }
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ current: document.path }));
    } catch (e) {
      res
        .writeHead(400)
        .end(e instanceof Error ? e.message : "This file cannot be opened.");
    }
  }
}

async function readPath(req: IncomingMessage) {
  let body = "";
  for await (const part of req) {
    body += part;
    if (body.length > 4096) throw new Error("Invalid request");
  }
  const { path } = JSON.parse(body);
  if (typeof path !== "string") throw new Error("Invalid request");
  return path;
}
