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
  Attachment,
  ChatEvent,
  ChatInfo,
  ChatSelection,
  Mention,
  NewChatEvent,
  Outcome,
  StepGroup,
  TidyList,
} from "../src/client/chat";
import { StudioClient } from "../src/client/client";
import { shorten as summaryOf } from "../src/client/review";
import { StudioError, type Task } from "../src/client/protocol";
import { isActive, type TaskWithDrafts } from "../src/client/state";
import { mcpAdapter, type EditServer } from "../vite/edit-server";
import { Claude } from "./claude";
import { Codex } from "./codex";
import { readCatalog, screenText } from "./context";
import { keepPicture, readPicture, type Picture } from "./pictures";
import {
  buildPrompt,
  edits,
  standing,
  systemFor,
  toolAnswer,
  toolPlaces,
  toolProblem,
  toolTargets,
  toolTitle,
} from "./prompt";
import type { Provider } from "./provider";
import { Scripted } from "./scripted";
import { askedFor, describeEdit, Layers } from "./steps";

const PROMPT_LIMIT = 20_000;
const RUNNING_LIMIT = 4;
/** An agent that was stopped is gone by then. */
const GONE_MS = 10_000;
const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms).unref());
const aborted = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    signal.addEventListener("abort", () => resolve(), { once: true });
  });
const CHAT_LIMIT = 50;
const HANDOVER_MS = 30_000;
const RENEW_MS = 20_000;
/** The server ends a session that was forgotten here. */
const IDLE_MS = 120_000;
/** Text arrives a few letters at a time. */
const FLUSH_MS = 40;

type Stored = {
  id: string;
  title: string;
  createdAt: number;
  events: ChatEvent[];
};
/** What the person sends. */
export type Message = {
  prompt: string;
  /** The human session that will delegate the task. */
  approver: string;
  mentions?: Mention[];
  images?: Attachment[];
  replaces?: number;
  again?: boolean;
  tidy?: TidyList;
};
type Session = { client: StudioClient; file: string };
type Chat = Stored & {
  approver: string;
  session?: Session;
  running?: AbortController;
  /** Resolves when the running turn has ended. */
  ended?: Promise<void>;
  /** Resolves when the agent of a turn that was stopped is gone, which is later. */
  gone?: Promise<unknown>;
  listeners: Set<(event: ChatEvent) => void>;
};

export type RunnerOptions = {
  server: EditServer;
  /** The state directory of the edit server. Conversations are kept below it. */
  stateDir: string;
  /** Default: what `NOX_STUDIO_AGENT` says, which is `claude`, `codex`, `scripted` or `off`. */
  provider?: Provider | null;
  log?: { error(text: string): void };
};

function configured(): Provider | null {
  switch (process.env.NOX_STUDIO_AGENT || "claude") {
    case "claude":
      return new Claude();
    case "codex":
      return new Codex();
    case "scripted":
      return new Scripted();
    default:
      return null;
  }
}

const refuse = (code: string, message: string) =>
  new StudioError(code, message);

const titleOf = (text: string) => text.trim().replace(/\s+/g, " ").slice(0, 80);
const shorten = (title: string) =>
  title.length > 32 ? title.slice(0, 31).trimEnd() + "…" : title;

/** Runs chats: one AI session each, with a model that has the Studio tools and nothing else. */
export class AgentRunner {
  private provider: Provider | null;
  private chats = new Map<string, Chat>();
  private folder: string;
  /** Holds session keys for the adapter. Only this user can read it. */
  private secrets: string | undefined;
  private closed = false;
  /** Sessions that are being closed. */
  private leaving = new Set<Promise<void>>();

  constructor(private options: RunnerOptions) {
    this.provider =
      options.provider === undefined ? configured() : options.provider;
    this.folder = join(options.stateDir, "chats");
    this.load();
  }

  async status(): Promise<AgentStatus> {
    const launcher = fileURLToPath(
      new URL("../agent/mcp.mjs", import.meta.url),
    );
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

  /** Tells in the terminal who answers a chat, or why nobody does. */
  async announce(log: { info(text: string): void }) {
    const { provider, model, available, reason } = await this.status();
    const who = [this.provider?.label ?? provider, model && `(${model})`];
    log.info(
      available
        ? `The Assistant uses ${who.filter(Boolean).join(" ")}.`
        : `The Assistant is not available. ${reason}`,
    );
  }

  list(): ChatInfo[] {
    return [...this.chats.values()]
      .map((chat) => ({ ...chat, updatedAt: updatedAt(chat) }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(({ id, title, createdAt, updatedAt, running, session, events }) => ({
        id,
        title,
        createdAt,
        updatedAt,
        running: !!running,
        session: session?.client.session || null,
        task: lastTask(events),
      }));
  }

  /** Begins a conversation. */
  async start(message: Message) {
    const { prompt, approver } = message;
    const provider = await this.ready(prompt);
    const title = titleOf(prompt);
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
      return await this.begin(chat, provider, message);
    } catch (e) {
      this.chats.delete(chat.id);
      rmSync(this.pictures(chat.id), { recursive: true, force: true });
      throw e;
    }
  }

  /** Gives a conversation another title, which a restart keeps. */
  rename(id: string, given: unknown) {
    const chat = this.get(id);
    const title = typeof given === "string" ? titleOf(given) : "";
    if (!title) throw refuse("invalid_request", "A title needs some text.");
    chat.title = title;
    this.save(chat);
  }

  /** The next message of the person. */
  async send(id: string, message: Message) {
    const chat = this.get(id);
    if (chat.running) throw refuse("chat_busy", "The agent is still working.");
    return this.begin(chat, await this.ready(message.prompt), message);
  }

  /** Forgets a conversation. What it saved stays in the history of the files. */
  async delete(id: string) {
    const chat = this.get(id);
    if (chat.running) throw refuse("chat_busy", "The agent is still working.");
    const { client } = chat.session ?? {};
    const open = client?.state?.tasks.some(
      (t) => isActive(t) && t.actor === client.session,
    );
    if (open) throw refuse("chat_busy", "Save or discard its changes first.");
    this.chats.delete(id);
    rmSync(join(this.folder, id + ".json"), { force: true });
    rmSync(this.pictures(id), { recursive: true, force: true });
    await this.leave(chat);
  }

  picture(id: string, name: string) {
    return readPicture(this.pictures(this.get(id).id), name);
  }
  private pictures = (id: string) => join(this.folder, id);

  /**
   * Stops the turn and discards its task. If the agent only waited for a permission, what it did
   * before stays for review.
   */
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
    const gone = Promise.all(chats.map((chat) => chat.gone));
    await Promise.race([gone, wait(GONE_MS)]);
    await Promise.all(chats.map((chat) => this.leave(chat)));
    await Promise.all(this.leaving);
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

  private async begin(chat: Chat, provider: Provider, message: Message) {
    const { prompt: text, approver, mentions, again, tidy } = message;
    const abort = new AbortController();
    // Before anything else, so that a second message cannot start a second turn.
    if (chat.running || this.closed)
      throw refuse("chat_busy", "The agent is still working.");
    chat.running = abort;
    let session: Session;
    let images: string[];
    let kept = false;
    let waits: TaskWithDrafts | undefined;
    const { replaces } = message;
    const before = [...chat.events];
    try {
      if (replaces !== undefined && replaces !== before.at(-1)?.turn)
        throw refuse("invalid_request", "Only the last message can change.");
      images = this.attach(chat, message.images ?? []);
      session = await this.session(chat, provider);
      const { state } = session.client;
      if (state?.sessions[approver]?.kind !== "human")
        throw refuse("forbidden", "Only a person in Studio can start a chat.");
      chat.approver = approver;
      if (replaces !== undefined)
        kept = await this.takeBack(chat, before, replaces);
      waits = this.waiting(chat);
    } catch (e) {
      chat.running = undefined;
      this.leaveWhenDone(chat);
      throw e;
    }
    const { client } = session;
    const turn = (before.at(-1)?.turn ?? 0) + 1;
    const selected = client.state!.selections[approver];
    const selection: ChatSelection | null = selected
      ? {
          path: selected.path,
          node: selected.node,
          name: selected.name,
          ...(selected.label && { label: selected.label }),
          component: selected.component,
        }
      : null;
    this.emit(chat, turn, {
      type: "turn",
      prompt: text,
      selection,
      ...(mentions?.length && { mentions }),
      ...(images.length && { images }),
      ...(replaces !== undefined && { replaces }),
      ...(again && { again }),
      at: Date.now(),
    });
    this.save(chat);
    const open = this.task(chat);
    const going = open ?? waits;
    const earlier = standing(chat.events).filter((e) => e.turn !== turn);
    const amended = going?.byHand.done;
    /** Written once the files are handed over, since the person can edit until then. */
    const prompt = (screen?: string) =>
      buildPrompt(text, selection, earlier, {
        mentions: mentions?.map((m) =>
          m.kind === "layer" && m.label
            ? { ...m, name: `${m.name} “${m.label}”` }
            : m,
        ),
        images: images.length,
        again,
        kept,
        amended,
        tidy,
        screen,
        tag: selected?.tag,
        line: selected?.line,
      });
    chat.ended = this.run(chat, session, provider, {
      turn,
      message: text,
      prompt,
      images: images.flatMap((name) => {
        const found = readPicture(this.pictures(chat.id), name);
        if (!found) return [];
        return { type: found.type, data: found.bytes.toString("base64") };
      }),
      open,
      goesOn: !!going,
      signal: abort.signal,
    }).finally(() => {
      chat.running = undefined;
      this.save(chat);
      this.leaveWhenDone(chat);
    });
    const { epoch, seq } = client.state!;
    const after = { epoch, seq };
    const result = { chat: chat.id, turn, session: client.session, after };
    return { ...result, task: open?.id ?? null, waits: waits?.id ?? null };
  }

  /** Stores new pictures, and checks the names of old ones. */
  private attach(chat: Chat, given: Attachment[]) {
    const folder = this.pictures(chat.id);
    return given.map((item) => {
      if ("data" in item) return keepPicture(folder, item);
      if (!readPicture(folder, item.name))
        throw refuse("invalid_request", "This picture is gone.");
      return item.name;
    });
  }

  /**
   * Discards what the last message did, so that another one can take its place. An earlier
   * message may have begun the draft. Then it stays, and this returns true.
   */
  private async takeBack(chat: Chat, events: ChatEvent[], turn: number) {
    const task = this.task(chat) ?? this.waiting(chat);
    if (!task) return false;
    const earlier = standing(events).some(
      (e) => e.type === "task" && e.task === task.id && e.turn !== turn,
    );
    if (earlier) return true;
    const { client } = chat.session!;
    const { seq } = await client.call("task.rollback", { task: task.id });
    await client.reached(seq);
    return false;
  }

  /** Ends the session of a chat. The next message opens another one. */
  private async leave(chat: Chat) {
    const { session } = chat;
    if (!session) return;
    chat.session = undefined;
    rmSync(session.file, { force: true });
    const left = session.client.close({ end: true });
    this.leaving.add(left);
    await left.finally(() => this.leaving.delete(left));
  }

  /**
   * An agent that does nothing is not here any more. While its draft waits for an answer it
   * stays, because the next message can go on with that draft.
   */
  private leaveWhenDone(chat: Chat) {
    const { session } = chat;
    if (!session) return;
    const { client } = session;
    const look = () => {
      if (chat.session !== session || chat.running) return stop();
      const open = client.state?.tasks.some(
        (t) => isActive(t) && t.actor === client.session,
      );
      if (open) return;
      stop();
      void this.leave(chat);
    };
    const stop = client.listen(look);
    look();
  }

  /** The AI session of the chat, which it keeps while it works or its draft waits. */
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
      idleMs: IDLE_MS,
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

  /**
   * The draft of this chat that an earlier session of the agent left. The edit server or Vite
   * was started again since.
   */
  private waiting(chat: Chat): TaskWithDrafts | undefined {
    if (this.task(chat)) return;
    const { client } = chat.session!;
    const { state } = client;
    const last = lastTask(chat.events);
    const task = state?.tasks.find((t) => t.id === last);
    // A server that kept nothing gives its IDs out again.
    const asked = standing(chat.events).some(
      (e) => e.type === "turn" && summaryOf(e.prompt) === task?.summary,
    );
    return task &&
      asked &&
      task.state === "submitted" &&
      task.approver === chat.approver &&
      !state?.sessions[task.actor]
      ? task
      : undefined;
  }

  private async run(
    chat: Chat,
    { client, file }: Session,
    provider: Provider,
    turn: {
      turn: number;
      message: string;
      prompt: (screen?: string) => string;
      images: Picture[];
      open: TaskWithDrafts | undefined;
      /** There was a draft before this turn. */
      goesOn: boolean;
      signal: AbortSignal;
    },
  ) {
    let over = false;
    const emit = (event: NewChatEvent) =>
      over || this.emit(chat, turn.turn, event);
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
      if (text !== shown) emit({ type: "task", ...event, at: Date.now() });
      shown = text;
      // The person took the files back or discarded the task.
      if (state === "cancelled" || (state === "rolled_back" && !answered(now)))
        stop();
    };
    const said = new Words((delta) => emit({ type: "text", delta }));
    const thought = new Words((delta) => emit({ type: "thought", delta }));
    const tools = new Map<
      string,
      {
        name: string;
        title: string;
        steps?: string[];
        groups?: StepGroup[];
        asks?: string;
        at?: number;
        input: unknown;
      }
    >();
    const layers = new Layers();
    /** What the task may do already. */
    const allowed = () => {
      const { state } = client;
      const now = state?.tasks.find((t) => t.id === task?.id);
      const targets = (now?.targets ?? []).map(({ document, ...parts }) => ({
        ...parts,
        path: state!.documents[document]?.path,
      }));
      return now && { ...now, targets };
    };
    let failure: string | undefined;
    /** What the agent said by ending its task, if it says nothing after. */
    let answer = "";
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
        // The one before has the same session, in which it could still change something.
        const stopped = aborted(abort.signal);
        await Promise.race([chat.gone, wait(GONE_MS), stopped]);
        const prompt = turn.prompt(
          await this.screen(client, task, chat, layers),
        );
        const work = provider.run({
          prompt,
          message: turn.message,
          images: turn.images,
          system: systemFor(readCatalog(this.options.server.catalog)),
          mcp: {
            command: await mcpAdapter(this.options.server.program),
            args: ["--state-dir", this.options.stateDir],
            env: { NOX_STUDIO_SESSION_FILE: file },
          },
          signal: abort.signal,
          text: (delta) => {
            if (delta) answer = "";
            thought.flush();
            said.add(delta);
          },
          thought: (delta) => {
            said.flush();
            thought.add(delta);
          },
          tool: (call, name, input) => {
            thought.flush();
            said.flush();
            const asks =
              name === "studio_request_scope" && input !== undefined
                ? askedFor(input, allowed())
                : undefined;
            const { reason } = (input ?? {}) as { reason?: unknown };
            const { revision } = (input ?? {}) as { revision?: unknown };
            const { steps, groups } = edits(name, input)
              ? describeEdit(input, layers.of(revision))
              : { steps: asks ? [String(reason)] : [], groups: [] };
            const title = asks ? `Asked for ${asks}` : toolTitle(name, input);
            const tool = {
              name,
              title,
              ...(steps.length && { steps }),
              ...(groups.length && { groups }),
              ...(asks && { asks, at: Date.now() }),
            };
            tools.set(call, { ...tool, input });
            const places = toolTargets(name, input);
            emit({
              type: "tool",
              call,
              ...tool,
              state: "running",
              ...(places && { places }),
            });
          },
          usage: (usage) => {
            said.flush();
            emit({ type: "usage", ...usage });
          },
          toolDone: (call, failed, result, picture) => {
            const given = tools.get(call);
            if (!given) return;
            const { input, ...tool } = given;
            const { revision } = (input ?? {}) as { revision?: unknown };
            if (!failed) layers.hear(result, revision);
            const places = failed
              ? undefined
              : toolPlaces(tool.name, input, result);
            let image: string | undefined;
            try {
              if (picture) image = keepPicture(this.pictures(chat.id), picture);
            } catch {
              // The agent has seen it. Only the chat goes without.
            }
            if (!failed && tool.name === "studio_commit")
              answer = String((input as { note?: string })?.note ?? "");
            if (!failed && /_(?:read|edit|undo)$/.test(tool.name) && task)
              void this.learn(client, task.id, layers);
            const { detail, told } = failed
              ? toolProblem(result)
              : { detail: toolAnswer(tool.name, result), told: undefined };
            emit({
              type: "tool",
              call,
              ...tool,
              ...(!failed &&
                !picture &&
                tool.name === "studio_screenshot" && {
                  title: "No picture, because the code has not run",
                }),
              state: failed ? "failed" : "done",
              ...(places && { places }),
              ...(detail && { detail }),
              ...(told && { told }),
              ...(image && { image }),
            });
          },
        });
        // A model that is told to stop, or a picture on its way, can take seconds.
        await Promise.race([work, stopped]);
        chat.gone = work.catch(() => {});
      }
    } catch (e) {
      if (!abort.signal.aborted) failure = explain((e as Error).message);
    }
    thought.flush();
    said.flush();
    clearInterval(renewal);
    let outcome: Outcome = "cancelled";
    try {
      if (task)
        // Half of a new request is not a result. One that went on keeps what was there.
        outcome = await this.finish(
          client,
          task.id,
          turn.signal.aborted || (!!failure && !turn.goesOn),
          said.last,
        );
    } catch (e) {
      failure ??= (e as Error).message;
    }
    unwatch();
    turn.signal.removeEventListener("abort", stop);
    if (task) watch();
    if (outcome === "answered" && answer && said.last.trim() !== answer.trim())
      emit({ type: "text", delta: answer });
    if (failure) {
      this.options.log?.error(`The chat agent failed: ${failure}`);
      emit({ type: "error", message: failure });
      outcome = "failed";
    }
    over = true;
    const { epoch, seq } = client.state ?? {};
    const after = epoch && seq !== undefined ? { epoch, seq } : undefined;
    this.emit(chat, turn.turn, {
      type: "done",
      outcome,
      at: Date.now(),
      ...(after && { after }),
    });
  }

  /** What the layers of a draft show, for the words of the next step. */
  private async learn(client: StudioClient, id: string, known: Layers) {
    const { files } = await client
      .call("task.read", { task: id })
      .catch(() => ({ files: [] }));
    known.learn(files);
  }

  /** What the model gets to see of the screen before it asks. It can still read it by itself. */
  private async screen(
    client: StudioClient,
    { id, targets, ...allowed }: TaskWithDrafts,
    { approver }: Chat,
    known: Layers,
  ) {
    try {
      const selected = client.state?.selections[approver]?.document;
      const target = targets.find((t) => t.document === selected) ?? targets[0];
      const { document } = target;
      const { files } = await client.call("task.read", { task: id });
      const file =
        files.find((f) => f.document === document) ??
        (await client.call("document.read", { document })).document;
      known.learn([...files, file]);
      const { components, functions, jsx } = target;
      const parts = [
        ...(components ?? []),
        ...(functions ?? []),
        ...(jsx ?? []).map((name) => `the JSX of ${name}`),
      ];
      const places = parts.length
        ? parts.map((part) => `${part} in ${file.path}`)
        : [`all of ${file.path}`];
      const others = targets.filter((t) => t !== target);
      // Nobody has to know why there are none.
      const { conditions } = await client
        .call("conditions.read", { document })
        .catch(() => ({ conditions: null }));
      const { documents } = client.state!;
      const named = [...(components ?? []), ...(jsx ?? [])];
      return screenText(
        file,
        allowed,
        [
          ...places,
          ...others.flatMap((t) => documents[t.document]?.path ?? []),
        ],
        named.length === 1 ? named[0] : undefined,
        conditions?.revision === file.revision ? conditions.nodes : undefined,
      );
    } catch {
      return undefined;
    }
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
    if (answered(task)) return "answered";
    if (!isActive(task)) return "cancelled";
    // Nobody said no to what is there. The person only did not want to answer the question.
    const unanswered = discard && !!task.expansion && !!task.changes.length;
    if (unanswered) discard = false;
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
    return unanswered ? "stopped" : "review";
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
    stored.sort((a, b) => updatedAt(b) - updatedAt(a));
    for (const old of stored.splice(CHAT_LIMIT)) {
      rmSync(join(this.folder, old.id + ".json"), { force: true });
      rmSync(this.pictures(old.id), { recursive: true, force: true });
    }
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

/** The agent ended the task with an answer in place of a change. */
const answered = ({ state, reason }: Task) =>
  state === "rolled_back" && reason === "answered";

const lastTask = (events: ChatEvent[]) =>
  [...events].reverse().find((e) => e.type === "task")?.task ?? null;

const updatedAt = ({ events, createdAt }: Stored) =>
  [...events].reverse().find((e) => e.type === "turn")?.at ?? createdAt;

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
