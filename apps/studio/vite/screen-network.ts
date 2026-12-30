import { existsSync, readFileSync, unwatchFile, watchFile } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename, dirname, join } from "node:path";
import { loadConfigFromFile } from "vite";
import type { StudioConfig } from "../package/index.mjs";
import {
  placeIn,
  whatCounts,
  type ConfigProblem,
} from "../src/client/config-problem";
import {
  canAllow,
  type FrameNetwork,
  type NetworkAnswer,
  type NetworkRequest,
} from "../src/client/network";
import { unknownSettings, wrongSettings } from "./config-keys";
import type { Address, Log } from "./edit-server";
import { formatted, readFormats } from "./format";
import { frameNetwork, networkFrom } from "./network";
import {
  editConfig,
  linesFor,
  newConfig,
  variablesFor,
  type ConfigEdit,
  type NetworkEdit,
} from "./network-edit";
import { isOwnPage } from "./proxy";

const NAME = "nox-studio.config";
const EXTENSIONS = ["ts", "mts", "js", "mjs"];
const env = { command: "serve", mode: "development" } as const;

export const findConfig = (directory: string) =>
  EXTENSIONS.map((e) => join(directory, `${NAME}.${e}`)).find(existsSync);

/** What each configuration had that nothing can use. */
const wrong = new WeakMap<object, ReturnType<typeof wrongSettings>>();
/**
 * Runs the configuration of a project, as at the start. A value of a wrong type is left out, so that
 * the rest of the file counts.
 */
export async function readConfig(file: string) {
  if (!existsSync(file)) throw new Error(`${file} does not exist.`);
  const loaded = await loadConfigFromFile(env, file, dirname(file));
  if (!loaded) throw new Error(`${file} could not be read.`);
  const mistakes = wrongSettings(loaded.config);
  const keys = mistakes.map(({ key }) => key);
  const config = Object.fromEntries(
    Object.entries(loaded.config).filter(([key]) => !keys.includes(key)),
  ) as StudioConfig;
  wrong.set(config, mistakes);
  return config;
}

/** What a page shows of it. */
export type AboutNetwork = {
  network: FrameNetwork;
  /** Hosts that the configuration lists, also if the mode does not let them through. */
  listedHosts: readonly string[];
  /** Nobody has chosen the mode. */
  usualNetwork: boolean;
  /** Why the configuration as it is now does not count. */
  configProblem?: ConfigProblem;
};
type Settings = Pick<StudioConfig, "frameNetwork" | "frameHosts">;

/** What is wrong with a configuration. Only for mistakes in the syntax the place is known. */
async function problemOf(file: string, error: Error): Promise<ConfigProblem> {
  const name = basename(file);
  const source = await readFile(file, "utf8").catch(() => undefined);
  if (source === undefined)
    return { file: name, message: "The file cannot be read any more." };
  const { default: ts } = await import("typescript");
  const [first] =
    ts.transpileModule(source, { fileName: name, reportDiagnostics: true })
      .diagnostics ?? [];
  if (!first) return { file: name, message: error.message.slice(0, 500) };
  return {
    file: name,
    line: source.slice(0, first.start ?? 0).split("\n").length,
    message: ts.flattenDiagnosticMessageText(first.messageText, " "),
  };
}

const sentenceOf = (problem: ConfigProblem) =>
  `${placeIn(problem)}: ${problem.message} ${whatCounts(problem)}`;
/** What a configuration that can be read says in vain. The line is that of the first mistake. */
function ignoredIn(
  file: string,
  config: StudioConfig,
  more: string | undefined,
): ConfigProblem | undefined {
  const mistakes = [...unknownSettings(config), ...(wrong.get(config) ?? [])];
  const messages = mistakes.map(({ message }) => message);
  if (more) messages.push(more);
  if (!messages.length) return;
  let source = "";
  try {
    source = readFileSync(file, "utf8");
  } catch {
    // It was there a moment ago.
  }
  const key = mistakes[0]?.key ?? "setup";
  const line = source
    .split("\n")
    .findIndex((text) =>
      [...text.matchAll(/(?:^|[\s{,])(["']?)([\w$-]+)\1\s*:/g)].some(
        ([, , name]) => name === key,
      ),
    );
  return {
    file: basename(file),
    ...(line >= 0 && { line: line + 1 }),
    message: messages.join(" "),
    partly: true,
  };
}

/** How often to look at the configuration. A file that is not there yet cannot be watched. */
export const LOOK_MS = 1000;

/**
 * Where the code of the screens may go, while Studio runs. The configuration of the project says it
 * and everybody who works on the project shares that, so this is the only place it is written to.
 */
export class ScreenNetwork {
  private settings: Settings = {};
  private problem: ConfigProblem | undefined;
  /** One change at a time. */
  private last: Promise<unknown> = Promise.resolve();
  private stop = () => {};
  private tell: () => void = () => {};
  /**
   * Hears of every configuration that could be read, also about what else it says. Returns what is
   * wrong with that.
   */
  heard: (config: StudioConfig) => string | undefined = () => undefined;
  private log: Log = { info: () => {}, error: () => {} };
  now: FrameNetwork;

  constructor(
    /** Where a configuration belongs that is not there yet. */
    private directory: string,
    private file: string | undefined,
    private config: StudioConfig = {},
    private variables: Partial<
      Record<"NOX_STUDIO_FRAME_NETWORK" | "NOX_STUDIO_FRAME_HOSTS", string>
    > = { ...process.env },
  ) {
    this.settings = config;
    this.now = this.read(config);
  }

  /** For the examples of the repository, whose configuration says nothing else. */
  static async open(directory: string) {
    const file = findConfig(directory);
    return new ScreenNetwork(
      directory,
      file,
      file ? await readConfig(file) : {},
    );
  }

  /** The name of the configuration, also of one that is not there yet. */
  get fileName() {
    return basename(this.file ?? findConfig(this.directory) ?? `${NAME}.ts`);
  }
  about(): AboutNetwork {
    const { frameNetwork: mode, frameHosts = [] } = this.settings;
    const { NOX_STUDIO_FRAME_NETWORK, NOX_STUDIO_FRAME_HOSTS } = this.variables;
    return {
      network: this.now,
      listedHosts: frameNetwork("listed", frameHosts).hosts,
      usualNetwork: !(
        mode ||
        frameHosts.length ||
        NOX_STUDIO_FRAME_NETWORK ||
        NOX_STUDIO_FRAME_HOSTS
      ),
      ...(this.problem && { configProblem: this.problem }),
    };
  }

  /** Follows the file, which a person can change as well. `tell` hears of another policy. */
  follow(log: Log, tell: () => void) {
    this.log = log;
    this.tell = tell;
    this.ignored(this.config, this.heard(this.config));
    const files = this.file
      ? [this.file]
      : EXTENSIONS.map((e) => join(this.directory, `${NAME}.${e}`));
    for (const file of files)
      watchFile(file, { interval: LOOK_MS, persistent: false }, this.again);
    this.stop = () => files.forEach((file) => unwatchFile(file, this.again));
  }
  /** Ends once nothing reads or writes the file any more. */
  async close() {
    this.stop();
    await this.last;
  }

  private read = ({ frameNetwork, frameHosts }: Settings) =>
    networkFrom(frameNetwork, frameHosts, this.variables);

  private next<T>(work: () => Promise<T>) {
    const result = this.last.then(work, work);
    this.last = result.catch(() => {});
    return result;
  }

  /** Reads it again, because something that it names is there now or gone. */
  readonly again = () =>
    void this.next(() => this.load().catch((e: Error) => this.refuse(e))).catch(
      () => {},
    );
  /** Reads the file again. One that is broken leaves everything as it is, and opens nothing. */
  private async load() {
    const file = this.file ?? findConfig(this.directory);
    if (!file) return;
    try {
      const config = await readConfig(file);
      const network = this.read(config);
      frameNetwork("listed", config.frameHosts);
      const before = JSON.stringify(this.about());
      this.file = file;
      this.settings = config;
      this.now = network;
      this.ignored(config, this.heard(config));
      if (JSON.stringify(this.about()) === before) return;
      this.log.info(
        `Network of the screens: ${[network.mode, ...network.hosts].join(" ")}`,
      );
      this.tell();
    } catch (e) {
      this.log.error(
        `Studio goes on with the last settings that worked, because ${basename(file)} cannot be read: ${(e as Error).message}`,
      );
      throw e;
    }
  }
  /** Keeps what a configuration that works says in vain, also for the terminal. */
  private ignored(config: StudioConfig, more: string | undefined) {
    const before = this.problem?.message;
    this.problem = this.file ? ignoredIn(this.file, config, more) : undefined;
    if (this.problem && this.problem.message !== before)
      this.log.error(sentenceOf(this.problem));
  }
  /** Tells the person as well, who may not look at the terminal. */
  private async refuse(error: Error) {
    const file = this.file ?? findConfig(this.directory);
    if (!file) return;
    const problem = await problemOf(file, error);
    if (JSON.stringify(problem) === JSON.stringify(this.problem)) return;
    this.problem = problem;
    this.tell();
  }

  change(request: NetworkRequest): Promise<NetworkAnswer> {
    return this.next(() => this.write(request));
  }

  private async write(request: NetworkRequest): Promise<NetworkAnswer> {
    const { NOX_STUDIO_FRAME_NETWORK: mode, NOX_STUDIO_FRAME_HOSTS: names } =
      this.variables;
    const listed =
      "allow" in request
        ? (known: readonly string[]) => [
            ...new Set([...known, ...request.allow]),
          ]
        : undefined;
    const wanted = "allow" in request ? "listed" : request.mode;
    if (mode || names) {
      const known = names
        ? frameNetwork("listed", names.split(",")).hosts
        : this.about().listedHosts;
      const hosts = listed?.(known) ?? known;
      return {
        state: "environment",
        code: variablesFor({ mode: wanted, hosts }),
      };
    }
    // Somebody can have saved it a moment ago.
    if (this.file ?? findConfig(this.directory))
      await this.load().catch(() => {});
    const hosts = listed?.(this.about().listedHosts);
    const edit: NetworkEdit = { mode: wanted, ...(hosts && { hosts }) };
    return this.put(edit, !!request.create, () => {
      const { mode, hosts } = this.now;
      return (
        mode === wanted && (edit.hosts ?? []).every((h) => hosts.includes(h))
      );
    });
  }

  /** Writes something else into the configuration. `holds` tells whether Studio took it over. */
  configure(edit: ConfigEdit, agreed: boolean, holds: () => boolean) {
    return this.next(() => this.put(edit, agreed, holds));
  }
  private async put(
    edit: ConfigEdit,
    agreed: boolean,
    holds: () => boolean,
  ): Promise<Exclude<NetworkAnswer, { state: "environment" }>> {
    const file = this.file ?? findConfig(this.directory);
    if (!file) return this.create(edit, agreed);

    const name = basename(file);
    const paste = (why: string) => ({
      state: "paste" as const,
      file: name,
      why,
      code: linesFor(edit),
    });
    const source = await readFile(file, "utf8").catch(() => undefined);
    if (source === undefined) return paste("it cannot be read");
    const { default: ts } = await import("typescript");
    const { format } = await readFormats(this.directory, [file]);
    const edited = editConfig(ts, source, name, edit, format.default);
    if ("why" in edited) return paste(edited.why);
    let { text } = edited;
    // A file that Prettier writes stays one, and any other one keeps its layout.
    if ((await formatted(dirname(file), name, source)) === source)
      text = await formatted(dirname(file), name, text);
    if ((await readFile(file, "utf8")) !== source)
      return paste("it was changed at the same time");
    if (text !== source) await writeFile(file, text);
    if (await this.load().then(holds, () => false))
      return { state: "changed", file: name };
    await writeFile(file, source);
    await this.load().catch(() => {});
    return paste("it did not work with the change");
  }

  private async create(
    edit: ConfigEdit,
    agreed: boolean,
  ): Promise<Extract<NetworkAnswer, { state: "missing" | "changed" }>> {
    const { directory } = this;
    const name = `${NAME}.ts`;
    let typed = true;
    try {
      createRequire(join(directory, name)).resolve("@lesomnus/nox-studio");
    } catch {
      typed = false;
    }
    const code = await formatted(directory, name, newConfig(edit, typed));
    if (!agreed) return { state: "missing", file: name, code };
    // Never over one that came meanwhile.
    await writeFile(join(directory, name), code, { flag: "wx" });
    await this.load();
    return { state: "changed", file: name };
  }

  /**
   * Answers a page of Studio. The screen has another origin, and an AI session is not a person: both
   * are refused, so that whoever wants to get out cannot open the door.
   */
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
    if (req.method !== "POST" || !isOwnPage(req))
      return answer(403, { error: "Only a page of Studio may do this." });
    if (!(await isPerson(req, server)))
      return answer(403, { error: "Only a person may do this." });
    let request: NetworkRequest;
    try {
      let body = "";
      for await (const part of req) {
        body += part;
        if (body.length > 10_000) throw new Error("Too long");
      }
      request = requestFrom(JSON.parse(body), req.headers.host!, server);
    } catch (e) {
      return answer(400, { error: (e as Error).message });
    }
    try {
      answer(200, await this.change(request));
    } catch (e) {
      answer(500, { error: (e as Error).message });
    }
  }
}

function requestFrom(
  body: unknown,
  own: string,
  server: Address | undefined,
): NetworkRequest {
  const { allow, mode, create } = (body ?? {}) as Record<string, unknown>;
  const more = create === true ? { create } : {};
  if (allow === undefined)
    return { mode: frameNetwork(String(mode)).mode, ...more };
  const ports = [own, server ? new URL(server.url).host : own].map(
    (host) => /:(\d+)$/.exec(host)?.[1] ?? "",
  );
  if (!Array.isArray(allow) || !allow.length || allow.length > 50)
    throw new Error("Name the hosts to allow.");
  for (const host of allow)
    if (
      typeof host !== "string" ||
      !ports.every((port) => canAllow(host, { port }))
    )
      throw new Error(`“${host}” cannot be allowed here.`);
  return { allow, ...more };
}

/** Asks the edit server whether a session of a person sends this. The page has its key. */
export async function isPerson(
  req: IncomingMessage,
  server: Address | undefined,
) {
  const key = req.headers["x-nox-session"];
  if (!server || typeof key !== "string" || !key) return false;
  try {
    const response = await fetch(new URL("/v1/rpc", server.url), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${server.token}`,
        "x-nox-session": key,
      },
      body: JSON.stringify({
        requestId: "network",
        op: "state.read",
        params: {},
      }),
    });
    const { ok, result } = (await response.json()) as {
      ok: boolean;
      result?: {
        session?: string;
        sessions?: { id: string; kind: string }[];
      };
    };
    const own = result?.sessions?.find(({ id }) => id === result.session);
    return ok && own?.kind === "human";
  } catch {
    return false;
  }
}
