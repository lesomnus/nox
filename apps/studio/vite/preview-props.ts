import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { isOwnPage } from "./proxy";

type Props = Record<string, unknown>;
const LIMIT = 256 * 1024;
const isObject = (value: unknown): value is Props =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * What the app would pass to its screens, as somebody typed it in Studio. It stays on this
 * machine, next to the journal of the edit server, and never gets into the app.
 */
export class PreviewProps {
  private readonly path: string;
  private writing: Promise<void> = Promise.resolve();
  constructor(private readonly directory: string) {
    this.path = join(directory, "preview-props.json");
  }

  private async read(): Promise<Record<string, Props>> {
    try {
      const all = JSON.parse(await readFile(this.path, "utf8"));
      return isObject(all) ? (all as Record<string, Props>) : {};
    } catch {
      return {};
    }
  }

  private async write(path: string, props: Props | null) {
    const all = new Map(Object.entries(await this.read()));
    if (props) all.set(path, props);
    else all.delete(path);
    await mkdir(this.directory, { recursive: true });
    const content = JSON.stringify(Object.fromEntries(all), null, 2);
    await writeFile(this.path + ".new", content + "\n");
    await rename(this.path + ".new", this.path);
  }

  /** `GET` returns those of all screens. `POST {path, props}` replaces or removes some. */
  async handle(req: IncomingMessage, res: ServerResponse) {
    if (req.method === "GET")
      return void res
        .writeHead(200, {
          "content-type": "application/json",
          "cache-control": "no-store",
        })
        .end(JSON.stringify(await this.read()));
    if (
      req.method !== "POST" ||
      req.headers["content-type"] !== "application/json" ||
      !isOwnPage(req)
    )
      return void res.writeHead(403).end();
    try {
      const parts: Buffer[] = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > LIMIT) throw new Error("These properties are too large.");
        parts.push(part);
      }
      const { path, props } = JSON.parse(Buffer.concat(parts).toString("utf8"));
      if (typeof path !== "string" || !(props === null || isObject(props)))
        throw new Error("Invalid request");
      const next = this.writing.then(() => this.write(path, props));
      this.writing = next.catch(() => {});
      await next;
      res.writeHead(204).end();
    } catch (e) {
      res.writeHead(400).end(e instanceof Error ? e.message : "Not saved.");
    }
  }
}
