import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  AgentStatus,
  ChatEvent,
  ChatInfo,
  ChatSelection,
  NewChatEvent,
  Outcome,
} from "../src/client/chat";
import { StudioClient } from "../src/client/client";
import { StudioError } from "../src/client/protocol";
import { isActive, type TaskWithDrafts } from "../src/client/state";
import { mcpAdapter, type EditServer } from "../vite/edit-server";
import { Claude } from "./claude";
import {
  buildPrompt,
  layerNames,
  SYSTEM,
  toolAnswer,
  toolProblem,
  toolSteps,
  toolTitle,
} from "./prompt";
import type { Provider } from "./provider";
import { Scripted } from "./scripted";

const PROMPT_LIMIT = 20_000;
const RUNNING_LIMIT = 4;
const CHAT_LIMIT = 50;
const HANDOVER_MS = 30_000;
const RENEW_MS = 20_000;
/** Text arrives a few letters at a time. */
const FLUSH_MS = 40;

type Stored = {
  id: string;
  title: string;
  createdAt: number;
  events: ChatEvent[];
};
type Session = { client: StudioClient; file: string };
type Chat = Stored & {
  approver: string;
  session?: Session;
  running?: AbortController;
  /** Resolves when the running turn has ended. */
  ended?: Promise<void>;
  listeners: Set<(event: ChatEvent) => void>;
};

export type RunnerOptions = {
  server: EditServer;
  /** The state directory of the edit server. Conversations are kept below it. */
  stateDir: string;
  /** Default: what `NOX_STUDIO_AGENT` says, which is `claude`, `scripted` or `off`. */
  provider?: Provider | null;
  log?: { error(text: string): void };
};

function configured(): Provider | null {
  switch (process.env.NOX_STUDIO_AGENT || "claude") {
    case "claude":
      return new Claude();
    case "scripted":
      return new Scripted();
    default:
      return null;
  }
}

const refuse = (code: string, message: string) =>
  new StudioError(code, message);

/** Runs chats: one AI session each, with a model that has the Studio tools and nothing else. */
const shorten = (title: string) =>
  title.length > 32 ? title.slice(0, 31).trimEnd() + "…" : title;

export class AgentRunner {
  private provider: Provider | null;
  private chats = new Map<string, Chat>();
  private folder: string;
  /** Holds session keys for the adapter. Only this user can read it. */
  private secrets: string | undefined;
  private closed = false;

  constructor(private options: RunnerOptions) {
    this.provider =
      options.provider === undefined ? configured() : options.provider;
    this.folder = join(options.stateDir, "chats");
    this.load();
  }

  async status(): Promise<AgentStatus> {
    const launcher = fileURLToPath(new URL("mcp.mjs", import.meta.url));
    const env: Record<string, string> = {
      NOX_STUDIO_STATE_DIR: this.options.stateDir,
    };
    // Otherwise the launcher finds the one that was built with the server.
    if (process.env.NOX_STUDIO_SERVER || process.env.NOX_STUDIO_MCP)
      await mcpAdapter(this.options.server.program).then(
        (path) => (env.NOX_STUDIO_MCP = path),
        () => {},
      );
    const variables = Object.entries(env)
      .map(([name, value]) => `--env ${quote(`${name}=${value}`)}`)
      .join(" ");
    const entry = { command: "node", args: [launcher], env };
    const external = {
      config: JSON.stringify({ mcpServers: { "nox-studio": entry } }, null, 2),
      command: `claude mcp add nox-studio ${variables} -- node ${quote(launcher)} --label "Claude Code"`,
    };
    if (!this.provider)
      return {
        provider: "off",
        model: null,
        available: false,
        reason: "The chat is turned off by NOX_STUDIO_AGENT.",
        external,
      };
    return {
      provider: this.provider.name,
      ...(await this.provider.status()),
      external,
    };
  }

  list(): ChatInfo[] {
    return [...this.chats.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(({ id, title, createdAt, running, session }) => ({
        id,
        title,
        createdAt,
        running: !!running,
        session: session?.client.session || null,
      }));
  }

  /** Begins a conversation. `approver` is the human session that will delegate the task. */
  async start(prompt: string, approver: string) {
    const provider = await this.ready(prompt);
    const title = prompt.trim().replace(/\s+/g, " ").slice(0, 80);
    const chat: Chat = {
      id: randomUUID(),
      title,
      createdAt: Date.now(),
      events: [],
      approver,
      listeners: new Set(),
    };
    this.chats.set(chat.id, chat);
    try {
      return await this.begin(chat, provider, prompt, approver);
    } catch (e) {
      this.chats.delete(chat.id);
      throw e;
    }
  }

  /** The next message of the person. */
  async send(id: string, prompt: string, approver: string) {
    const chat = this.get(id);
    if (chat.running) throw refuse("chat_busy", "The agent is still working.");
    return this.begin(chat, await this.ready(prompt), prompt, approver);
  }

  /** Stops the turn and discards its task. */
  async cancel(id: string) {
    const chat = this.get(id);
    chat.running?.abort();
    await chat.ended;
  }

  /** Repeats the events after `after` and then follows. Returns a function that stops. */
  follow(id: string, after: number, listener: (event: ChatEvent) => void) {
    const chat = this.get(id);
    for (const event of chat.events) if (event.id > after) listener(event);
    chat.listeners.add(listener);
    return () => void chat.listeners.delete(listener);
  }

  async close() {
    this.closed = true;
    const chats = [...this.chats.values()];
    for (const chat of chats) chat.running?.abort();
    await Promise.all(chats.map((chat) => chat.ended));
    await Promise.all(
      chats.map((chat) => chat.session?.client.close({ end: true })),
    );
    if (this.secrets) rmSync(this.secrets, { recursive: true, force: true });
  }

  private get(id: string) {
    const chat = this.chats.get(id);
    if (!chat) throw refuse("chat_not_found", "This chat does not exist.");
    return chat;
  }

  private async ready(prompt: string) {
    if (!prompt.trim()) throw refuse("invalid_request", "Say what to change.");
    if (prompt.length > PROMPT_LIMIT)
      throw refuse("invalid_request", "This message is too long.");
    const { available, reason } = await this.status();
    if (!this.provider || !available)
      throw refuse("agent_unavailable", reason ?? "No agent is available.");
    const running = [...this.chats.values()].filter((c) => c.running);
    if (running.length >= RUNNING_LIMIT)
      throw refuse("chat_busy", "Too many chats are running.");
    return this.provider;
  }

  private async begin(
    chat: Chat,
    provider: Provider,
    message: string,
    approver: string,
  ) {
    const abort = new AbortController();
    // Before anything else, so that a second message cannot start a second turn.
    if (chat.running || this.closed)
      throw refuse("chat_busy", "The agent is still working.");
    chat.running = abort;
    let session: Session;
    try {
      session = await this.session(chat, provider);
      const { state } = session.client;
      if (state?.sessions[approver]?.kind !== "human")
        throw refuse("forbidden", "Only a person in Studio can start a chat.");
    } catch (e) {
      chat.running = undefined;
      throw e;
    }
    chat.approver = approver;
    const { client } = session;
    const before = [...chat.events];
    const turn = (before.at(-1)?.turn ?? 0) + 1;
    const selected = client.state!.selections[approver];
    const selection: ChatSelection | null = selected
      ? {
          path: selected.path,
          node: selected.node,
          name: selected.name,
          component: selected.component,
        }
      : null;
    this.emit(chat, turn, { type: "turn", prompt: message, selection });
    this.save(chat);
    const open = this.task(chat);
    const prompt = buildPrompt(message, selection, before);
    chat.ended = this.run(chat, session, provider, {
      turn,
      message,
      prompt,
      open,
      signal: abort.signal,
    }).finally(() => {
      chat.running = undefined;
      this.save(chat);
    });
    const result = { chat: chat.id, turn, session: client.session };
    return { ...result, task: open?.id ?? null };
  }

  /** The AI session of the chat, which it keeps for all its turns. */
  private async session(chat: Chat, provider: Provider): Promise<Session> {
    if (chat.session) {
      await chat.session.client.connect();
      return chat.session;
    }
    this.secrets ??= mkdtempSync(join(tmpdir(), "nox-studio-agent-"));
    const file = join(this.secrets, chat.id);
    const { server } = this.options;
    const client = new StudioClient({
      url: () => server.current?.url ?? "http://127.0.0.1:0",
      token: () => server.current?.agentToken ?? "",
      kind: "ai",
      // Several chats can be at work at once.
      label: `${provider.label}: ${shorten(chat.title)}`,
      store: {
        load: () => null,
        save: (value) => writeFileSync(file, value, { mode: 0o600 }),
      },
    });
    chat.session = { client, file };
    await client.connect();
    return chat.session;
  }

  /** The open task of the chat's session that its person began. */
  private task(chat: Chat): TaskWithDrafts | undefined {
    const { client } = chat.session!;
    return client.state?.tasks.find(
      (t) =>
        isActive(t) &&
        t.actor === client.session &&
        t.approver === chat.approver,
    );
  }

  private async run(
    chat: Chat,
    { client, file }: Session,
    provider: Provider,
    turn: {
      turn: number;
      message: string;
      prompt: string;
      open: TaskWithDrafts | undefined;
      signal: AbortSignal;
    },
  ) {
    const emit = (event: NewChatEvent) => this.emit(chat, turn.turn, event);
    const abort = new AbortController();
    const stop = () => abort.abort();
    turn.signal.addEventListener("abort", stop);
    if (turn.signal.aborted) stop();
    let task = turn.open;
    let shown = "";
    const watch = () => {
      const now = task && client.state?.tasks.find((t) => t.id === task!.id);
      // After a restart of the edit server the task is gone.
      if (!now) return task ? stop() : undefined;
      const { id, state, execution, expansion } = now;
      const asksScope = !!expansion;
      const event = { task: id, state, execution, asksScope };
      const text = JSON.stringify(event);
      if (text !== shown) emit({ type: "task", ...event });
      shown = text;
      // The person took the files back or discarded the task.
      if (state === "cancelled" || state === "rolled_back") stop();
    };
    const said = new Words((delta) => emit({ type: "text", delta }));
    const tools = new Map<
      string,
      { name: string; title: string; steps?: string[] }
    >();
    let names = new Map<string, string>();
    let failure: string | undefined;
    let unwatch = () => {};
    let renewal: ReturnType<typeof setInterval> | undefined;
    try {
      if (!task) {
        emit({ type: "status", status: "waiting" });
        task = await this.handover(chat, client, abort.signal);
      }
      if (task) {
        watch();
        unwatch = client.listen(watch);
        renewal = setInterval(() => void renew(client, task!.id), RENEW_MS);
        emit({ type: "status", status: "working" });
        await provider.run({
          prompt: turn.prompt,
          message: turn.message,
          system: SYSTEM,
          mcp: {
            command: await mcpAdapter(this.options.server.program),
            args: ["--state-dir", this.options.stateDir],
            env: { NOX_STUDIO_SESSION_FILE: file },
          },
          signal: abort.signal,
          text: (delta) => said.add(delta),
          tool: (call, name, input) => {
            said.flush();
            const steps = toolSteps(name, input, names);
            const title = toolTitle(name, input);
            const tool = { name, title, ...(steps.length && { steps }) };
            tools.set(call, tool);
            emit({ type: "tool", call, ...tool, state: "running" });
          },
          toolDone: (call, failed, result) => {
            const tool = tools.get(call);
            if (!tool) return;
            if (!failed) names = layerNames(result) ?? names;
            const detail = failed
              ? toolProblem(result)
              : toolAnswer(tool.name, result);
            emit({
              type: "tool",
              call,
              ...tool,
              state: failed ? "failed" : "done",
              ...(detail && { detail }),
            });
          },
        });
      }
    } catch (e) {
      if (!abort.signal.aborted) failure = explain((e as Error).message);
    }
    said.flush();
    clearInterval(renewal);
    let outcome: Outcome = "cancelled";
    try {
      if (task)
        // Half of a new request is not a result. One that went on keeps what was there.
        outcome = await this.finish(
          client,
          task.id,
          turn.signal.aborted || (!!failure && !turn.open),
          said.last,
        );
    } catch (e) {
      failure ??= (e as Error).message;
    }
    unwatch();
    turn.signal.removeEventListener("abort", stop);
    if (task) watch();
    if (failure) {
      this.options.log?.error(`The chat agent failed: ${failure}`);
      emit({ type: "error", message: failure });
      outcome = "failed";
    }
    emit({ type: "done", outcome });
  }

  /** Waits until the person's page has delegated a task to the session. */
  private handover(chat: Chat, client: StudioClient, signal: AbortSignal) {
    return new Promise<TaskWithDrafts | undefined>((resolve, reject) => {
      const end = (task?: TaskWithDrafts) => {
        clearTimeout(timer);
        unlisten();
        signal.removeEventListener("abort", aborted);
        resolve(task);
      };
      const aborted = () => end();
      const look = () => {
        const task = this.task(chat);
        if (task) end(task);
      };
      const unlisten = client.listen(look);
      const timer = setTimeout(() => {
        end();
        reject(new Error("No task arrived."));
      }, HANDOVER_MS);
      signal.addEventListener("abort", aborted);
      if (signal.aborted) aborted();
      look();
    });
  }

  /** Leaves nothing open that nobody works on. */
  private async finish(
    client: StudioClient,
    id: string,
    discard: boolean,
    note: string,
  ): Promise<Outcome> {
    const { task } = await client.call("task.read", { task: id });
    if (task.state === "committed") return "saved";
    if (!isActive(task)) return "cancelled";
    if (discard || !task.changes.length) {
      const { seq } = await client.call("task.rollback", { task: id });
      await client.reached(seq);
      return discard ? "cancelled" : "answered";
    }
    if (task.state !== "submitted") {
      const { seq } = await client.call("task.submit", {
        task: id,
        step: task.step,
        note: note.slice(0, 2000),
      });
      await client.reached(seq);
    }
    return "review";
  }

  private emit(chat: Chat, turn: number, data: NewChatEvent) {
    const id = (chat.events.at(-1)?.id ?? 0) + 1;
    const event: ChatEvent = { id, turn, ...data };
    chat.events.push(event);
    for (const listener of [...chat.listeners]) listener(event);
  }

  private save({ id, title, createdAt, events }: Chat) {
    try {
      mkdirSync(this.folder, { recursive: true, mode: 0o700 });
      const path = join(this.folder, id + ".json");
      const text = JSON.stringify({ id, title, createdAt, events });
      writeFileSync(path + ".tmp", text, { mode: 0o600 });
      renameSync(path + ".tmp", path);
    } catch (e) {
      this.options.log?.error(`Could not keep a chat: ${(e as Error).message}`);
    }
  }

  private load() {
    const names = (() => {
      try {
        return readdirSync(this.folder).filter((n) => n.endsWith(".json"));
      } catch {
        return [];
      }
    })();
    const stored: Stored[] = [];
    for (const name of names)
      try {
        const text = readFileSync(join(this.folder, name), "utf8");
        const chat: Stored = JSON.parse(text);
        if (chat.id + ".json" === name && Array.isArray(chat.events))
          stored.push(chat);
      } catch {
        // Not one of ours, or broken. It is not worth a failed start.
      }
    stored.sort((a, b) => b.createdAt - a.createdAt);
    for (const old of stored.splice(CHAT_LIMIT))
      rmSync(join(this.folder, old.id + ".json"), { force: true });
    for (const chat of stored) {
      this.chats.set(chat.id, {
        ...chat,
        approver: "",
        listeners: new Set(),
      });
      const last = chat.events.at(-1);
      if (last && last.type !== "done")
        this.emit(this.chats.get(chat.id)!, last.turn, {
          type: "done",
          outcome: "interrupted",
        });
    }
  }
}

/** Says what happened to the agent in words that need no knowledge of MCP. */
const explain = (message: string) =>
  /connection closed|EPIPE|not connected/i.test(message)
    ? "The agent stopped unexpectedly."
    : message;

/** Joins the letters of a stream, and remembers the last paragraph as a note. */
class Words {
  /** What was said since the last tool call. */
  last = "";
  private waiting = "";
  private fresh = true;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private send: (text: string) => void) {}

  add(text: string) {
    if (!text) return;
    if (this.fresh) this.last = "";
    this.fresh = false;
    this.last += text;
    this.waiting += text;
    this.timer ??= setTimeout(() => this.pass(), FLUSH_MS);
  }

  /** Ends a paragraph. */
  flush() {
    this.pass();
    this.fresh = true;
  }

  private pass() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.waiting) this.send(this.waiting);
    this.waiting = "";
  }
}

async function renew(client: StudioClient, id: string) {
  const { state, session } = client;
  const task = state?.tasks.find((t) => t.id === id);
  if (!state || !task || task.state === "submitted") return;
  const leases = task.attached
    .map((d) => state.leases[d])
    .filter((l) => l?.owner === session)
    .map(({ document, token }) => ({ document, token }));
  if (leases.length)
    await client.call("lease.renew", { leases }).catch(() => {});
}

const quote = (text: string) =>
  /^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`;
