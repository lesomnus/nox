import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { bundled, platform, platforms } from "../package/programs.mjs";
import { trace } from "./trace";
import type { ExecutionPolicy } from "../src/client/protocol";

const manifest = fileURLToPath(
  new URL("../server/Cargo.toml", import.meta.url),
);

export type Log = { info(text: string): void; error(text: string): void };
/** Where the server listens, and the secret that must stay on this side of the browser. */
export type Address = { url: string; token: string; agentToken: string };

function findCargo() {
  const name = process.platform === "win32" ? "cargo.exe" : "cargo";
  const directories = [
    ...(process.env.PATH ?? "").split(delimiter),
    join(process.env.CARGO_HOME ?? join(homedir(), ".cargo"), "bin"),
  ];
  return directories
    .filter(Boolean)
    .map((directory) => join(directory, name))
    .find(existsSync);
}

/** How often somebody who waits for the compiler hears of it. */
const PROGRESS_MS = 15_000;

/** What somebody without Rust can do. */
function withoutCargo() {
  const has = platforms();
  return has.length
    ? `This Nox Studio has a built edit server for ${has.join(", ")}, and this computer is ${platform}. It can build its own with Rust, but cargo was not found.`
    : "Nox Studio needs Rust to build its edit server, and cargo was not found.";
}

/**
 * The path of the program: the one that came with the package, or else one that is built here if
 * its sources changed.
 */
export async function buildEditServer(
  log: Log,
  every = PROGRESS_MS,
): Promise<string> {
  const given = process.env.NOX_STUDIO_SERVER;
  if (given) return resolve(given);
  const ready = bundled("nox-studio-server");
  if (ready) return ready;
  const cargo = findCargo();
  if (!cargo)
    throw new Error(
      `${withoutCargo()} Install it from https://rustup.rs, or set NOX_STUDIO_SERVER to a built nox-studio-server.`,
    );
  const started = Date.now();
  const passed = () => {
    const seconds = Math.round((Date.now() - started) / 1000);
    return seconds < 60
      ? `${seconds} s`
      : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
  };
  /** How many packages are compiled, or were already. */
  let packages = 0;
  let progress: ReturnType<typeof setInterval> | undefined;
  // Nothing to do takes well under this time.
  const notice = setTimeout(() => {
    log.info(
      "Compiling the Nox Studio edit server. The first time takes a few minutes, and later starts do not…",
    );
    progress = setInterval(
      () =>
        log.info(
          `Still compiling the edit server: ${packages} packages are done after ${passed()}…`,
        ),
      every,
    );
  }, 1500);
  try {
    const build = spawn(
      cargo,
      [
        "build",
        "--locked",
        "--quiet",
        "--package=nox-studio-server",
        "--package=nox-studio-mcp",
        "--message-format=json-render-diagnostics",
        "--manifest-path",
        manifest,
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    let program: string | undefined;
    const lines = createInterface({ input: build.stdout });
    lines.on("line", (line) => {
      if (!line.startsWith("{")) return;
      const message = JSON.parse(line);
      if (message.reason === "compiler-artifact") packages++;
      if (message.target?.name === "nox-studio-server" && message.executable)
        program = message.executable;
    });
    const code = await new Promise<number | null>((done, failed) => {
      build.on("error", failed);
      build.on("close", done);
    });
    if (code !== 0 || !program)
      throw new Error(
        "The Nox Studio edit server did not compile. See the messages of cargo above.",
      );
    if (Date.now() - started > 1500)
      log.info(`Compiled the edit server in ${passed()}.`);
    return program;
  } finally {
    clearTimeout(notice);
    clearInterval(progress);
  }
}

/** The MCP adapter for AI agents, which is built together with the server. */
export async function mcpAdapter(server: Promise<string> | string) {
  const name =
    process.platform === "win32" ? "nox-studio-mcp.exe" : "nox-studio-mcp";
  const path = resolve(
    process.env.NOX_STUDIO_MCP ?? join(dirname(await server), name),
  );
  if (!existsSync(path))
    throw new Error(
      `The MCP adapter is missing at ${path}. Set NOX_STUDIO_MCP to a built nox-studio-mcp.`,
    );
  return path;
}

export type EditServerOptions = {
  root: string;
  /** Directories with sources of Studio itself, which it does not open. */
  own?: string[];
  /** Default: `.nox-studio` in the root. */
  stateDir?: string;
  /** When code of an AI session may run before it is committed. Default: `ask`. */
  executionPolicy?: ExecutionPolicy;
  /** A file with what can be edited. Default: the catalog that the server was built with. */
  catalog?: string;
  log: Log;
};

/** A crash within this time after a restart is not worth another restart. */
const HEALTHY_MS = 60_000;

/** `stopped` means that it ended and does not come back without `restart`. */
export type ServerStatus = "running" | "starting" | "stopped";

/** The Rust edit server as a child process. It ends with this process in any case. */
export class EditServer {
  private address: Address | undefined;
  private child: ChildProcess | undefined;
  private closing = false;
  private stopped = false;
  private restarted = 0;

  private constructor(
    readonly program: string,
    private options: EditServerOptions,
  ) {}

  static async start(options: EditServerOptions) {
    const program = await buildEditServer(options.log);
    const server = new EditServer(program, options);
    await server.spawn();
    return server;
  }

  /** Undefined while the server is down. */
  get current() {
    return this.address;
  }

  get status(): ServerStatus {
    return this.address ? "running" : this.stopped ? "stopped" : "starting";
  }

  /** Starts a server that ended for good. */
  async restart() {
    if (!this.stopped || this.closing) return;
    this.stopped = false;
    this.restarted = Date.now();
    try {
      await this.spawn();
    } catch (e) {
      this.stopped = true;
      throw e;
    }
  }

  /** The file with what can be edited, if it is not the one that the server was built with. */
  get catalog() {
    return this.options.catalog;
  }

  get pid() {
    return this.child?.pid;
  }

  async stop() {
    this.closing = true;
    const { child } = this;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const ended = new Promise((resolve) => child.once("exit", resolve));
    child.stdin?.end();
    const force = setTimeout(() => child.kill("SIGKILL"), 5000);
    await ended;
    clearTimeout(force);
  }

  private spawn() {
    const { root, own = [], stateDir, executionPolicy, log } = this.options;
    const { catalog } = this.options;
    // Vite checks where a request comes from and does not forward the Origin.
    const args = ["--root", root, "--port", "0", "--exit-with-stdin"];
    for (const directory of own) args.push("--own", directory);
    if (stateDir) args.push("--state-dir", stateDir);
    if (catalog) args.push("--catalog", catalog);
    if (executionPolicy) args.push("--execution-policy", executionPolicy);
    const child = spawn(this.program, args, {
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child = child;
    const began = Date.now();
    trace("edit", `Started with the process ID ${child.pid}.`);
    // Writing to a server that just ended must not end Vite.
    child.stdin.on("error", () => {});
    let complaint = "";
    createInterface({ input: child.stderr }).on("line", (line) => {
      trace("edit", line);
      if (this.address) log.error(line);
      else complaint += line + "\n";
    });
    return new Promise<void>((resolve, reject) => {
      child.on("error", reject);
      createInterface({ input: child.stdout }).once("line", (line) => {
        try {
          const { url, token, agentToken } = JSON.parse(line);
          this.address = { url, token, agentToken };
          trace("edit", `It listens at ${url} after ${Date.now() - began} ms.`);
          resolve();
        } catch {
          reject(new Error("The edit server answered: " + line));
        }
      });
      child.on("close", (code, signal) => {
        trace("edit", `It ended: ${signal ?? code}.`);
        const ready = this.address !== undefined;
        this.address = undefined;
        if (!ready)
          reject(
            new Error("The edit server did not start. " + complaint.trim()),
          );
        else if (!this.closing) this.ended(code, signal);
      });
    });
  }

  private ended(code: number | null, signal: string | null) {
    const { log } = this.options;
    // Ctrl+C reaches the server at the same time as Vite.
    if (code === 0 || signal === "SIGINT") {
      log.info("The edit server was stopped.");
      this.stopped = true;
      return;
    }
    const how = signal ? `by ${signal}` : `with code ${code}`;
    if (Date.now() - this.restarted < HEALTHY_MS) {
      log.error(
        `The edit server ended again ${how}. Editing is off until you restart it in Studio or restart Vite.`,
      );
      this.stopped = true;
      return;
    }
    log.error(
      `The edit server ended unexpectedly ${how}. Starting it again. Unsaved drafts are lost.`,
    );
    this.restarted = Date.now();
    this.spawn().then(
      () => log.info("The edit server is running again."),
      (e: Error) => {
        this.stopped = true;
        log.error(e.message);
      },
    );
  }
}

type Shared = { server: Promise<EditServer>; users: number };
// Vite loads its configuration again when it restarts, and starts the new server before it
// closes the old one. Only one edit server can run per workspace, so both share it.
const key = Symbol.for("nox-studio-edit-servers");
const registry = globalThis as unknown as { [key]?: Map<string, Shared> };
const shared: Map<string, Shared> = (registry[key] ??= new Map());

/** Starts the edit server of a workspace, or joins the one this process already runs. */
export async function useEditServer(options: EditServerOptions) {
  const name = JSON.stringify([options.root, options.stateDir]);
  let entry = shared.get(name);
  if (!entry) {
    entry = { server: EditServer.start(options), users: 0 };
    shared.set(name, entry);
  }
  const { server } = entry;
  entry.users++;
  let released = false;
  const release = async () => {
    if (released) return;
    released = true;
    if (--entry.users) return;
    shared.delete(name);
    await server.then(
      (s) => s.stop(),
      () => {},
    );
  };
  try {
    return { server: await server, release };
  } catch (e) {
    await release();
    throw e;
  }
}
