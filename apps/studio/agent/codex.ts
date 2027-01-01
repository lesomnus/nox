import { execFile, spawn, type ChildProcess } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import type { Picture } from "./pictures";
import type { Availability, Provider, Turn } from "./provider";

const SERVER = "nox-studio";
export const DEFAULT_MODEL = "gpt-6.2-sol";
/** The version whose requests were read for what follows. */
const READ_VERSION = "0.180.0";

/** A person can take their time to answer a request for permission. */
const PATIENCE_S = 7 * 24 * 60 * 60;
const MAX_CALLS = 80;
/** Codex ends at once when it is told to. This is for one that hangs. */
const KILL_MS = 3000;
const LOGIN_MS = 10_000;

// What Codex needs to run and to reach the API. The rest of the environment is none of its business.
const PASSED =
  /^(PATH|SYSTEMROOT|COMSPEC|PATHEXT|TMPDIR|TEMP|TMP|LANG|LC_ALL|(HTTPS?|NO|ALL)_PROXY|CODEX_CA_CERTIFICATE|SSL_CERT_\w+)$/i;
/** Where a login is, and the keychain that can have it. */
const PASSED_FOR_LOGIN =
  /^(HOME|USERPROFILE|APPDATA|LOCALAPPDATA|XDG_\w+|DBUS_SESSION_BUS_ADDRESS|CODEX_HOME)$/i;

/** Everything Codex can do besides the tools of an MCP server, as far as it has a switch. */
const OFF = [
  "shell_tool",
  "unified_exec",
  "shell_snapshot",
  // Scripts of the model, through which most models reach what has no switch of its own.
  "code_mode_host",
  "view_image",
  "image_generation",
  "browser_use",
  "computer_use",
  "in_app_browser",
  "sleep_tool",
  "goals",
  "memories",
  "hooks",
  "apps",
  "plugins",
  "remote_plugin",
  "tool_suggest",
  "skill_mcp_dependency_install",
  "workspace_dependencies",
  "statsig_gates",
];

/** The models know their usual tools, and some are still offered although they refuse. */
const NOTE =
  "Call the Studio tools directly. `exec`, `wait`, `apply_patch` and everything else that is not a Studio tool is switched off here and only returns an error.";

type Env = Record<string, string | undefined>;
type Item = { id: string; type: string } & Record<string, unknown>;
type Event = {
  type: string;
  item?: Item;
  message?: string;
  error?: { message: string };
  usage?: { input_tokens: number; output_tokens: number };
};
type Content = {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
};

/** The program, from `NOX_STUDIO_CODEX` or `PATH`. */
function find(env: Env) {
  const runs = (path: string) => {
    try {
      accessSync(path, constants.X_OK);
      return statSync(path).isFile();
    } catch {
      return false;
    }
  };
  if (env.NOX_STUDIO_CODEX) {
    const path = resolve(env.NOX_STUDIO_CODEX);
    return runs(path) ? path : undefined;
  }
  const name = process.platform === "win32" ? "codex.exe" : "codex";
  return (env.PATH ?? env.Path ?? "")
    .split(delimiter)
    .filter(Boolean)
    .map((directory) => join(directory, name))
    .find(runs);
}

const keyOf = (env: Env) => env.CODEX_API_KEY || env.OPENAI_API_KEY;
const loginAllowed = (env: Env) => env.NOX_STUDIO_CODEX_LOGIN === "1";
const option = (name: string, value: unknown) => [
  "-c",
  // JSON of these values is TOML as well.
  `${name}=${JSON.stringify(value)}`,
];
// Otherwise a login in the keychain is not found, since the configuration that says so is not read.
const ANY_STORE = option("cli_auth_credentials_store", "auto");

/**
 * OpenAI's Codex as a program, `codex exec`, with an API key or, if the person allows it, a login.
 * It is not a dependency, since it is larger than everything else together.
 */
export class Codex implements Provider {
  name = "codex" as const;
  label = "Codex";
  private model: string;

  constructor(private env: Env = process.env) {
    this.model = env.NOX_STUDIO_MODEL || DEFAULT_MODEL;
  }

  async status(): Promise<Availability> {
    const reason = await this.missing();
    return { model: this.model, available: !reason, reason };
  }

  /** Why Codex cannot be used, for the person. */
  private async missing() {
    const { env } = this;
    const program = find(env);
    if (!program)
      return env.NOX_STUDIO_CODEX
        ? "NOX_STUDIO_CODEX does not name a program that runs."
        : "Codex is not installed. Install it with npm install -g @openai/codex, or name the program in NOX_STUDIO_CODEX, and restart Studio.";
    if (keyOf(env)) return null;
    if (loginAllowed(env))
      return (await this.loggedIn(program))
        ? null
        : "Codex has no login. Run codex login, or set OPENAI_API_KEY and restart Studio.";
    // Only whether it is there. Studio never reads it.
    const home = env.CODEX_HOME || join(env.HOME || homedir(), ".codex");
    if (existsSync(join(home, "auth.json")))
      return "Set OPENAI_API_KEY and restart Studio. Your Codex login can work too, but it is not known whether Codex then tells the model about your account, and your own AGENTS.md of Codex goes along. Set NOX_STUDIO_CODEX_LOGIN=1 if that is fine.";
    return "No access to Codex was found. Set OPENAI_API_KEY and restart Studio.";
  }

  private loggedIn(program: string) {
    const options = { env: this.environment(), timeout: LOGIN_MS };
    return new Promise<boolean>((done) =>
      execFile(program, ["login", "status", ...ANY_STORE], options, (e) =>
        done(!e),
      ),
    );
  }

  /** `empty` is a directory that takes the place of the person's own, if there is a key. */
  private environment(empty?: string) {
    const key = keyOf(this.env);
    const passed = Object.entries(this.env).filter(
      ([name]) => PASSED.test(name) || (!key && PASSED_FOR_LOGIN.test(name)),
    );
    return {
      ...Object.fromEntries(passed),
      // Codex has its settings, AGENTS.md, skills and login below these.
      ...(key &&
        empty && {
          CODEX_API_KEY: key,
          CODEX_HOME: empty,
          HOME: empty,
          USERPROFILE: empty,
        }),
    } as NodeJS.ProcessEnv;
  }

  async run(turn: Turn) {
    if (turn.signal.aborted) return;
    const program = find(this.env);
    if (!program) throw new Error("Codex is not installed.");
    const place = mkdtempSync(join(tmpdir(), "nox-studio-"));
    const home = join(place, "home");
    const cwd = join(place, "work");
    let child: ChildProcess | undefined;
    let ended: Promise<number | null> | undefined;
    const stop = () => child && end(child);
    try {
      mkdirSync(home);
      mkdirSync(cwd);
      const system = join(place, "system.md");
      writeFileSync(system, `${turn.system}\n\n${NOTE}\n`);
      const names = turn.images.map((picture, i) => keep(cwd, picture, i));
      child = spawn(program, this.arguments(turn, system, place, names), {
        cwd,
        env: this.environment(home),
        stdio: ["pipe", "pipe", "pipe"],
        // The `codex` of npm starts the real one. As a group, both can be ended.
        detached: process.platform !== "win32",
        windowsHide: true,
      });
      const running = child;
      ended = new Promise((done, fail) => {
        running.on("error", fail);
        running.on("close", done);
      });
      // Somebody waits for it below, but maybe not yet.
      ended.catch(() => {});
      turn.signal.addEventListener("abort", stop);
      let complaint = "";
      running.stderr!.setEncoding("utf8");
      running.stderr!.on(
        "data",
        (text) => (complaint = (complaint + text).slice(-2000)),
      );
      // It can end before it has read everything.
      running.stdin!.on("error", () => {});
      running.stdin!.end(turn.prompt);

      const reader = new Reader(turn);
      for await (const line of createInterface({ input: running.stdout! })) {
        if (turn.signal.aborted) return;
        if (line.trim()) reader.read(line);
      }
      const code = await ended;
      if (turn.signal.aborted) return;
      if (reader.failure) throw new Error(reader.failure);
      if (code !== 0 || !reader.complete)
        throw new Error(
          tooOld(complaint) ??
            `Codex exited with code ${code}: ${complaint.trim() || "it said nothing."}`,
        );
    } catch (e) {
      if (!turn.signal.aborted) throw e;
    } finally {
      stop();
      await ended?.catch(() => {});
      turn.signal.removeEventListener("abort", stop);
      rmSync(place, { recursive: true, force: true, maxRetries: 3 });
    }
  }

  private arguments(
    { mcp }: Turn,
    system: string,
    place: string,
    images: string[],
  ) {
    const server = (name: string, value: unknown) =>
      option(`mcp_servers.${SERVER}.${name}`, value);
    const { OPENAI_BASE_URL: url } = this.env;
    return [
      "exec",
      "--json",
      // A setting that this version does not know ends it, instead of being left out.
      "--strict-config",
      "--ignore-user-config",
      "--ignore-rules",
      "--ephemeral",
      "--skip-git-repo-check",
      "--color=never",
      `--model=${this.model}`,
      // An edit of one screen. The person waits next to it.
      "--effort=medium",
      "--reasoning-summary=concise",
      "--sandbox=read-only",
      "--web-search=disabled",
      "--no-subagents",
      ...OFF.flatMap((feature) => ["--disable", feature]),
      ...option("approval_policy", "never"),
      ...option("model_instructions_file", system),
      // What Codex tells about the machine, and the AGENTS.md of a project.
      ...option("include_environment_context", false),
      ...option("include_permissions_instructions", false),
      ...option("include_apps_instructions", false),
      ...option("include_collaboration_mode_instructions", false),
      ...option("project_doc_max_bytes", 0),
      ...option("skills.include_instructions", false),
      ...option("skills.bundled.enabled", false),
      ...option("tools.update_plan.enabled", false),
      ...option("tools.experimental_request_user_input.enabled", false),
      ...option("shell_environment_policy.inherit", "none"),
      ...option("history.persistence", "none"),
      ...option("sqlite_home", place),
      ...option("analytics.enabled", false),
      ...option("check_for_update_on_startup", false),
      ...(keyOf(this.env)
        ? option("cli_auth_credentials_store", "ephemeral")
        : ANY_STORE),
      ...(url ? option("openai_base_url", url) : []),
      // Most models would only reach the tools through a script.
      ...option("features.code_mode.direct_only_tool_namespaces", [
        `mcp__${SERVER.replace("-", "_")}`,
      ]),
      // A screen with its source is longer than what Codex passes on by itself.
      ...option("tool_output_token_limit", 60_000),
      ...server("command", mcp.command),
      ...server("args", mcp.args),
      ...Object.entries(mcp.env).flatMap(([name, value]) =>
        server(`env.${name}`, value),
      ),
      ...server("required", true),
      ...server("default_tools_approval_mode", "approve"),
      ...server("tool_timeout_sec", PATIENCE_S),
      ...server("tool_input_schema_max_bytes", 200_000),
      // The model is told the path, so it is one that says nothing.
      ...images.map((name) => `--image=${name}`),
      "-",
    ];
  }
}

function keep(directory: string, { type, data }: Picture, index: number) {
  const name = `${index + 1}.${type.replace("image/", "")}`;
  writeFileSync(join(directory, name), Buffer.from(data, "base64"));
  return name;
}

/** Ends Codex and what it started, and insists after a while. */
function end(child: ChildProcess) {
  const running = () => child.exitCode === null && child.signalCode === null;
  const tell = (signal: NodeJS.Signals) => {
    if (!running() || child.pid === undefined) return;
    try {
      if (process.platform === "win32") child.kill(signal);
      else process.kill(-child.pid, signal);
    } catch {
      // It has just ended.
    }
  };
  tell("SIGTERM");
  setTimeout(() => tell("SIGKILL"), KILL_MS).unref();
}

/** A Codex that lacks one of the switches does not start, so that nothing stays on by accident. */
function tooOld(complaint: string) {
  const unknown =
    /unexpected argument '[^']+'|unknown configuration field `[^`]+`|unknown feature flag: \S+|invalid value '[^']+' for '[^']+'/i.exec(
      complaint,
    );
  return (
    unknown &&
    `This version of Codex does not know a setting that keeps it to the Studio tools (${unknown[0]}). Studio was made with Codex ${READ_VERSION}.`
  );
}

/** Tells the turn what the events of `codex exec --json` say. */
class Reader {
  /** Why the turn failed, in the words of Codex. */
  failure = "";
  complete = false;
  private calls = new Set<string>();
  private said = new Set<string>();
  private speaking = false;

  constructor(private turn: Turn) {}

  read(line: string) {
    let event: Event;
    try {
      event = JSON.parse(line);
    } catch {
      throw new Error(`Codex said something unexpected: ${line.slice(0, 200)}`);
    }
    switch (event.type) {
      case "item.started":
      case "item.updated":
        return this.item(event.item!, false);
      case "item.completed":
        return this.item(event.item!, true);
      case "turn.completed": {
        this.complete = true;
        // Cached tokens are in the first number, and those of its thoughts in the second.
        const { input_tokens = 0, output_tokens = 0 } = event.usage ?? {};
        return this.turn.usage({ input: input_tokens, output: output_tokens });
      }
      case "turn.failed":
        this.failure = event.error?.message || "Codex could not finish.";
    }
    // An `error` is also what it says before it tries again. If that was the end, the turn fails.
  }

  private item(item: Item, done: boolean) {
    switch (item.type) {
      case "agent_message":
        if (done) this.say(String(item.text ?? ""));
        return;
      case "reasoning":
        this.speaking = false;
        if (done) this.turn.thought(`\n${item.text}`);
        return;
      case "mcp_tool_call":
        return this.call(item, done);
      // A call without an event of its own, which is one that Codex refused: nothing that would
      // work is left. It does not say so here.
      case "tool_call":
        // What it says comes as a message too.
        if (item.tool === "send_message_to_user_async") return;
        this.begin(item, String(item.tool), {});
        if (done)
          this.turn.toolDone(
            item.id,
            true,
            `${item.tool} is not a tool of Studio, so it was refused.`,
          );
        return;
      case "error":
      case "todo_list":
      case "hook_prompt":
      case "function_call_output":
        return;
      default:
        // A command, a changed file, a search, another agent, or something newer than this.
        throw new Error(
          `Codex used something that Studio did not allow (${item.type}), so it was stopped.`,
        );
    }
  }

  private call(item: Item, done: boolean) {
    const tool = String(item.tool);
    // Codex lists the resources of all servers, which is the one of Studio, in its own name.
    const own =
      item.server === SERVER ||
      (item.server === "codex" && /^list_mcp_resource/.test(tool));
    if (!own)
      throw new Error(
        `Codex used a tool that Studio did not allow (${item.server}: ${tool}), so it was stopped.`,
      );
    this.begin(item, tool, item.arguments ?? {});
    if (!done) return;
    const { result, error } = item as {
      result?: { content?: Content[] } | null;
      error?: { message: string } | null;
    };
    const content = result?.content ?? [];
    const text = content.find((part) => part.type === "text")?.text;
    const image = content.find((part) => part.type === "image");
    this.turn.toolDone(
      item.id,
      item.status === "failed",
      text ?? error?.message ?? "",
      image?.data
        ? { type: image.mimeType ?? "image/png", data: image.data }
        : undefined,
    );
  }

  private begin({ id }: Item, name: string, input: unknown) {
    if (this.calls.has(id)) return;
    this.calls.add(id);
    this.speaking = false;
    if (this.calls.size > MAX_CALLS)
      throw new Error("Codex stopped after too many steps.");
    this.turn.tool(id, name, input);
  }

  private say(text: string) {
    // A message in the middle can come again at the end.
    if (!text || this.said.has(text)) return;
    this.said.add(text);
    this.turn.text(this.speaking ? `\n\n${text}` : text);
    this.speaking = true;
  }
}
