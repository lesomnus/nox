import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { normalizePath, type ViteDevServer } from "vite";
import type { StudioConfig } from "../package/index.mjs";
import type { Around, SetupAnswer } from "../src/client/around";
import type { Address, Log } from "./edit-server";
import { entryOf, setupFor, type Entry } from "./entry";
import { formatted } from "./format";
import { linesFor } from "./network-edit";
import { isOwnPage } from "./proxy";
import { isPerson, type ScreenNetwork } from "./screen-network";

const PLACE = "studio/setup.tsx";
const NOX = /^@lesomnus\/nox(\/|$)/;

export type Places = {
  /** Only files below it can be edited. */
  root: string;
  /** Where the configuration of Studio is, or would be. */
  directory: string;
  /** Where the app has its `index.html`. */
  app: string;
};

/** The module that surrounds the screens, while Studio runs, and a first one for an app without. */
export class AppSetup {
  constructor(
    private places: Places,
    private network: ScreenNetwork,
    /** The module now. */
    public now: string | undefined,
  ) {}

  /** Takes over what the configuration names. `tell` hears of another module. */
  follow(log: Log, tell: () => void) {
    this.network.heard = ({ setup }: StudioConfig) => {
      const next = setup && resolve(this.places.directory, setup);
      if ((next || undefined) === this.now) return;
      if (next && !existsSync(next))
        return log.error(
          `The setup of the screens stays as it is, because ${next} does not exist.`,
        );
      this.now = next || undefined;
      tell();
    };
  }

  /** What the entry has, without what Studio does itself for an app that uses Nox. */
  private async entry(): Promise<Entry | undefined> {
    const entry = await entryOf(this.places.app, this.places.root);
    return (
      entry && {
        ...entry,
        wrappers: entry.wrappers.filter(({ from }) => !NOX.test(from ?? "")),
      }
    );
  }

  /** What a screen lacks. `files` are those of its modules. */
  async missing(
    vite: ViteDevServer,
    files: ReadonlySet<string>,
  ): Promise<Around | undefined> {
    if (this.now) return;
    const entry = await this.entry();
    if (!entry) return;
    const importer = join(this.places.root, entry.file);
    const { pluginContainer } = vite.environments.client;
    const styles: string[] = [];
    for (const style of entry.styles) {
      if (NOX.test(style)) continue;
      const found = await pluginContainer
        .resolveId(style, importer)
        .catch(() => null);
      const file = normalizePath((found?.id ?? "").replace(/[?#].*$/, ""));
      if (!files.has(file)) styles.push(style);
    }
    const wrappers = entry.wrappers.map(({ name }) => name);
    if (styles.length || wrappers.length)
      return { file: entry.file, styles, wrappers };
  }

  /** Shows the setup, or writes it and has the configuration name it. */
  async create(agreed: boolean): Promise<SetupAnswer> {
    const { root, directory } = this.places;
    const entry = await this.entry();
    if (!entry) throw new Error("This project has no entry that Studio reads.");
    if (this.now)
      throw new Error(`The project has a setup: ${basename(this.now)}.`);
    const path = join(directory, PLACE);
    const place = relative(root, path).split(sep).join("/");
    const kept = existsSync(path);
    const code = kept
      ? await readFile(path, "utf8")
      : await formatted(directory, PLACE, setupFor(entry, place));
    if (agreed && !kept) {
      await mkdir(dirname(path), { recursive: true });
      // Never over one that came meanwhile.
      await writeFile(path, code, { flag: "wx" });
    }
    const edit = { setup: PLACE };
    const written = agreed
      ? await this.network.configure(edit, true, () => this.now === path)
      : undefined;
    const config = this.network.fileName;
    return {
      file: PLACE,
      code,
      ...(kept && { kept }),
      config: {
        file: config,
        code: linesFor(edit),
        ...(written?.state === "paste" && { why: written.why }),
      },
      done: written?.state === "changed",
    };
  }

  /** Only a person may write a file that runs around every screen. */
  async handle(
    req: IncomingMessage,
    res: ServerResponse,
    server: Address | undefined,
  ) {
    const answer = (status: number, body: object) =>
      void res
        .writeHead(status, {
          "content-type": "application/json",
          "cache-control": "no-store",
        })
        .end(JSON.stringify(body));
    if (!isOwnPage(req) || !(await isPerson(req, server)))
      return answer(403, { error: "Only a person may do this." });
    try {
      const { searchParams } = new URL(req.url ?? "", "http://localhost");
      answer(200, await this.create(searchParams.has("create")));
    } catch (e) {
      answer(500, { error: (e as Error).message });
    }
  }
}
