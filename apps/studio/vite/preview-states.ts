import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { isAddressHere } from "../src/client/place";
import { isOwnPage } from "./proxy";

type Props = Record<string, unknown>;
/** What the app would pass to a screen in one situation, such as "Empty" or "Loading". */
type PreviewState = { name: string; props: Props; address?: string };
const LIMIT = 256 * 1024;
const isObject = (value: unknown): value is Props =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isState = (value: unknown): value is PreviewState =>
  isObject(value) &&
  typeof value.name === "string" &&
  !!value.name.trim() &&
  isObject(value.props) &&
  (value.address === undefined ||
    (typeof value.address === "string" && isAddressHere(value.address)));
/** Two states with one name could not be told apart. */
const areStates = (value: unknown): value is PreviewState[] =>
  Array.isArray(value) &&
  value.every(isState) &&
  new Set(value.map((s) => s.name)).size === value.length;

/**
 * What the app would pass to its screens, as somebody typed it in Studio. It stays on this
 * machine, next to the journal of the edit server, and never gets into the app.
 */
export class PreviewStates {
  private readonly path: string;
  private writing: Promise<void> = Promise.resolve();
  constructor(private readonly directory: string) {
    this.path = join(directory, "preview-states.json");
  }

  private async read(): Promise<Record<string, PreviewState[]>> {
    try {
      const all: unknown = JSON.parse(await readFile(this.path, "utf8"));
      return Object.fromEntries(
        Object.entries(isObject(all) ? all : {}).filter(
          (entry): entry is [string, PreviewState[]] => areStates(entry[1]),
        ),
      );
    } catch {
      return {};
    }
  }

  private async write(path: string, states: PreviewState[]) {
    const all = new Map(Object.entries(await this.read()));
    if (states.length) all.set(path, states);
    else all.delete(path);
    await mkdir(this.directory, { recursive: true });
    const content = JSON.stringify(Object.fromEntries(all), null, 2);
    await writeFile(this.path + ".new", content + "\n");
    await rename(this.path + ".new", this.path);
  }

  /** `GET` returns those of all screens. `POST {path, states}` replaces those of one. */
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
      const { path, states } = JSON.parse(
        Buffer.concat(parts).toString("utf8"),
      );
      if (typeof path !== "string" || !areStates(states))
        throw new Error("Invalid request");
      const next = this.writing.then(() => this.write(path, states));
      this.writing = next.catch(() => {});
      await next;
      res.writeHead(204).end();
    } catch (e) {
      res.writeHead(400).end(e instanceof Error ? e.message : "Not saved.");
    }
  }
}
