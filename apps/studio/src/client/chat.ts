// Conversations with an AI agent, which `apps/studio/agent` runs next to the Vite dev server.
import type { StudioClient } from "./client";
import {
  StudioError,
  type Execution,
  type Permissions,
  type Selection,
  type TaskState,
} from "./protocol";
import { delegateTask, shorten } from "./review";
import { isActive, type ServerState } from "./state";

export type AgentStatus = {
  /** Who answers a chat. */
  provider: "claude" | "codex" | "scripted" | "off";
  model: string | null;
  available: boolean;
  /** Why a chat cannot start, for the person. */
  reason: string | null;
  /** How to connect an agent the person already runs. Contains no secret. */
  external: { config: string; command: string };
};
/**
 * How a turn ended. After `review` the task waits for `commitTask` or `discardTask`, and after
 * `stopped` as well: the person stopped the agent while it waited for a permission.
 */
export type Outcome =
  | "review"
  | "stopped"
  | "saved"
  | "answered"
  | "cancelled"
  | "failed"
  | "interrupted";
/** A step is `stopped` if the turn ended before it did. */
export type ToolState = "running" | "done" | "failed" | "stopped";
/** Something the person points at with `@` or by selecting several layers. */
export type Mention =
  | {
      kind: "layer";
      path: string;
      node: string;
      name: string;
      /** What it says on the screen, by which a person knows it. */
      label?: string;
      component?: string;
    }
  /** `write` tells whether the request may change the file. */
  | { kind: "file"; path: string; write: boolean };
/** A new picture in base64, or the name of one that the chat has. */
export type Attachment = { data: string } | { name: string };
/** Something in the file that has a better place. See `state/tidy.ts`. */
export type TidyItem = {
  kind: string;
  /** Each as `n1 Text “Lin Park”`, in the version that the page shows. */
  layers: string[];
  property: string;
  has: string;
  to?: string;
  /** What `to` is in the screen now, such as `16`. */
  worth?: string;
  /** Whether the screen looks the same afterwards, and otherwise what is different. */
  look: "exact" | "changes" | "unsure";
  by?: string;
  note?: string;
  /** The tokens on both sides of a value that none comes near. */
  choices?: {
    to: string;
    worth: string;
    by: string;
    commands: Record<string, unknown>[];
  }[];
  /** Design commands that do it. */
  commands: Record<string, unknown>[];
};
/** What a request to tidy up is about. */
export type TidyList = {
  items: TidyItem[];
  /** How many were left out. */
  more: number;
};
/** What a message can have besides its text. */
export type Extras = {
  mentions?: Mention[];
  images?: Attachment[];
  /** Takes the place of the last message, which has this number. */
  replaces?: number;
  /** The file was saved elsewhere, which ended an earlier attempt. */
  again?: boolean;
  tidy?: TidyList;
};
export type Usage = {
  /** Tokens, with those from the cache. */
  input: number;
  output: number;
  /** In US dollars, as the provider estimates it. */
  cost?: number;
  /** The person has a plan that covers it, so the cost is what an API key would have paid. */
  plan?: boolean;
};
/** Steps of an edit that are told in one line, by their places in `steps`. */
export type StepGroup = { text: string; steps: number[] };
/** The layers each step of an edit was about, in the version it made. */
export type Places = {
  path: string;
  revision: string;
  nodes: (string | null)[];
};
type EventData =
  | {
      type: "turn";
      prompt: string;
      selection: ChatSelection | null;
      mentions?: Mention[];
      /** Names of pictures. See `pictureUrl`. */
      images?: string[];
      replaces?: number;
      again?: boolean;
      at?: number;
    }
  | { type: "status"; status: "waiting" | "working" }
  | {
      type: "task";
      task: string;
      state: TaskState;
      execution: Execution;
      asksScope: boolean;
      at?: number;
    }
  | { type: "text"; delta: string }
  /** What the agent thinks. It is no part of the answer. */
  | { type: "thought"; delta: string }
  | {
      type: "tool";
      call: string;
      name: string;
      title: string;
      state: ToolState;
      /** What an edit does, one line per command. */
      steps?: string[];
      /** The same with everything alike in one line. */
      groups?: StepGroup[];
      /** What a request for permission is about, which is open while the call runs. */
      asks?: string;
      /** When the agent asked. */
      at?: number;
      /** While it runs, in the version that the agent changes. */
      places?: Places;
      detail?: string;
      /** What the agent read when the call failed, in the words that are for it. */
      told?: string;
      /** The name of a picture the tool returned. */
      image?: string;
    }
  | ({ type: "usage" } & Usage)
  | { type: "error"; message: string }
  | {
      type: "done";
      outcome: Outcome;
      at?: number;
      /** The last event of the edit server that the agent knew of. See `StudioClient.reached`. */
      after?: { epoch: string; seq: number };
    };
/** Numbered from 1 within a chat. */
export type ChatEvent = { id: number; turn: number } & EventData;
export type NewChatEvent = EventData;
export type ChatSelection = Pick<
  Selection,
  "path" | "node" | "name" | "label" | "component"
>;
export type ChatInfo = {
  id: string;
  title: string;
  createdAt: number;
  /** When the last message was sent. */
  updatedAt: number;
  running: boolean;
  /** The AI session of the chat, if it has one now. */
  session: string | null;
  /** The last task it worked on. */
  task: string | null;
};

export type ChatPart =
  | { type: "text"; text: string }
  /** What the agent thought before the next part. */
  | { type: "thought"; text: string }
  | {
      type: "tool";
      call: string;
      name: string;
      title: string;
      state: ToolState;
      steps?: string[];
      groups?: StepGroup[];
      asks?: string;
      at?: number;
      places?: Places;
      detail?: string;
      /** What the agent read when the call failed, in the words that are for it. */
      told?: string;
      image?: string;
    }
  | { type: "error"; message: string };
/** A request of the person and everything the agent did about it. */
export type ChatTurn = {
  turn: number;
  prompt: string;
  selection: ChatSelection | null;
  mentions: Mention[];
  images: string[];
  usage: Usage | null;
  /** `stopping` from the moment the person asked this page for it until the agent has ended. */
  status: "waiting" | "working" | "stopping" | "done";
  /** The ID of a task in `client.state.tasks`. */
  task: string | null;
  parts: ChatPart[];
  /** What the agent thinks now. Once it does or says something, that is one of the `parts`. */
  thought: string;
  outcome: Outcome | null;
  /** When the message was sent and when the work ended, for the time it took. */
  startedAt: number | null;
  endedAt: number | null;
  /** How long the agent has waited for answers of the person, without the wait of now. */
  waited: number;
  /** Since when it waits for one. */
  waitsSince: number | null;
};

/** How long the agent has worked by a moment, which does not count its waits for the person. */
export const workedUntil = (
  { startedAt, waited, waitsSince }: ChatTurn,
  now: number,
) => (startedAt === null ? null : (waitsSince ?? now) - startedAt - waited);

/** Adds the end of a wait. */
const answeredAt = ({ waited, waitsSince }: ChatTurn, at = waitsSince) => ({
  waited: waitsSince === null ? waited : waited + (at! - waitsSince),
  waitsSince: null,
});

/** Adds an event to the turns. */
export function reduceChat(turns: ChatTurn[], event: ChatEvent): ChatTurn[] {
  if (event.type === "turn") {
    const { turn, prompt, selection, mentions = [], images = [] } = event;
    const { replaces } = event;
    const fresh = { status: "waiting", task: null, outcome: null } as const;
    return [
      ...(replaces ? turns.filter((t) => t.turn !== replaces) : turns),
      {
        turn,
        prompt,
        selection,
        mentions,
        images,
        usage: null,
        ...fresh,
        parts: [],
        thought: "",
        startedAt: event.at ?? null,
        endedAt: null,
        waited: 0,
        waitsSince: null,
      },
    ];
  }
  return turns.map((turn) =>
    turn.turn === event.turn ? change(turn, event) : turn,
  );
}

/** The parts with what the agent thought until now, which something else follows. */
function withThought({ parts, thought }: ChatTurn): ChatPart[] {
  const text = thought.trim();
  return text ? [...parts, { type: "thought", text }] : parts;
}

function change(turn: ChatTurn, event: ChatEvent): ChatTurn {
  const parts = withThought(turn);
  switch (event.type) {
    case "status":
      return turn.status === "stopping"
        ? turn
        : { ...turn, status: event.status };
    case "task":
      return {
        ...turn,
        task: event.task,
        ...(!event.asksScope
          ? answeredAt(turn, event.at)
          : { waitsSince: turn.waitsSince ?? event.at ?? null }),
      };
    case "text": {
      const last = parts.at(-1);
      if (last?.type !== "text")
        return {
          ...turn,
          thought: "",
          parts: [...parts, { type: "text", text: event.delta }],
        };
      const text = last.text + event.delta;
      return {
        ...turn,
        thought: "",
        parts: [...parts.slice(0, -1), { ...last, text }],
      };
    }
    case "thought":
      return { ...turn, thought: turn.thought + event.delta };
    case "tool": {
      const { type: _, id: _id, turn: _turn, ...tool } = event;
      const { call } = tool;
      const part: ChatPart = { type: "tool", ...tool };
      const at = parts.findIndex((p) => p.type === "tool" && p.call === call);
      return {
        ...turn,
        thought: "",
        parts:
          at < 0
            ? [...parts, part]
            : parts.map((p, i) => (i === at ? part : p)),
      };
    }
    case "usage": {
      const { input, output, cost, plan } = event;
      return { ...turn, usage: { input, output, cost, plan } };
    }
    case "error":
      return {
        ...turn,
        thought: "",
        parts: [...parts, { type: "error", message: event.message }],
      };
    case "done":
      return {
        ...turn,
        status: "done",
        thought: "",
        // Nobody tells how a step went that was stopped.
        parts: parts.map((p) =>
          p.type === "tool" && p.state === "running"
            ? { ...p, state: "stopped" }
            : p,
        ),
        outcome: event.outcome,
        endedAt: event.at ?? null,
        ...answeredAt(turn, event.at),
      };
    default:
      return turn;
  }
}

export type AgentOptions = {
  /** Default: `/__nox/agent` of this page. */
  url?: string;
  fetch?: typeof fetch;
};
const PATH = "/__nox/agent";

async function request<T>(
  { url = PATH, fetch: send = fetch }: AgentOptions,
  path: string,
  body?: unknown,
  method = "POST",
): Promise<T> {
  const response = await send(url + path, {
    ...(method === "DELETE" && { method }),
    ...(body !== undefined && {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  const reply = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new StudioError(
      reply.error?.code ?? "unavailable",
      reply.error?.message ?? "The agent service does not answer.",
    );
  return reply;
}

export const agentStatus = (options: AgentOptions = {}) =>
  request<AgentStatus>(options, "/status");
/** Newest first. They outlive a reload and a restart of Vite. */
export const listChats = async (options: AgentOptions = {}) =>
  (await request<{ chats: ChatInfo[] }>(options, "/chats")).chats;

/** Removes a conversation with its pictures. Refused while its task is open. */
export const deleteChat = (id: string, options: AgentOptions = {}) =>
  request<object>(options, `/chats/${id}`, undefined, "DELETE");
/** The first request is the title of a conversation until it gets another one. */
export const renameChat = (
  id: string,
  title: string,
  options: AgentOptions = {},
) => request<object>(options, `/chats/${id}/title`, { title });
export const pictureUrl = (chat: string, name: string) =>
  `${PATH}/chats/${chat}/images/${name}`;

type Started = {
  chat: string;
  turn: number;
  /** The AI session to delegate to. */
  session: string;
  /** The open task the turn goes on with. */
  task: string | null;
  /** The open task that it goes on with once this page gave it to the session. */
  waits: string | null;
  /**
   * The last event of the edit server that the agent knew of. A draft that the message replaces is
   * gone by then. See `StudioClient.reached`.
   */
  after?: { epoch: string; seq: number };
};
export type ChatState = {
  turns: ChatTurn[];
  /** A turn is running. `send` has to wait and `cancel` is possible. */
  running: boolean;
  /** False while the stream is interrupted. It reconnects by itself. */
  connected: boolean;
};

/** One conversation. Works with `useChat` and with `useSyncExternalStore`. */
export class Chat {
  private state: ChatState = { turns: [], running: false, connected: false };
  private subscribers = new Set<() => void>();
  private last = 0;
  private stop = new AbortController();

  constructor(
    private client: StudioClient,
    readonly id: string,
    private options: AgentOptions = {},
  ) {
    void this.follow();
  }

  getState = () => this.state;
  subscribe = (listener: () => void) => {
    this.subscribers.add(listener);
    return () => void this.subscribers.delete(listener);
  };

  /**
   * Continues the conversation. If the last task still waits for review, the agent goes on with
   * it and `scope` is not used. Otherwise this delegates a new task.
   */
  async send(prompt: string, scope: Permissions, extras: Extras = {}) {
    const body = { ...extras, prompt, approver: this.client.session };
    const started = await request<Started>(
      this.options,
      `/chats/${this.id}/messages`,
      body,
    );
    await this.seen(started.turn);
    await handOver(this.client, this.options, started, prompt, scope);
  }

  /** Waits until the state has a turn. */
  async seen(turn: number) {
    const done = () =>
      this.stop.signal.aborted || (this.state.turns.at(-1)?.turn ?? 0) >= turn;
    if (done()) return;
    await new Promise<void>((resolve) => {
      const stop = this.subscribe(() => {
        if (!done()) return;
        stop();
        resolve();
      });
    });
  }

  /**
   * Stops the running turn and discards what it changed. An agent that waits for a permission
   * leaves it for review.
   */
  async cancel() {
    const { turns, running } = this.state;
    const { turn } = turns.at(-1) ?? {};
    const tell = (from: ChatTurn["status"][], status: ChatTurn["status"]) =>
      this.update({
        turns: this.state.turns.map((t) =>
          t.turn === turn && from.includes(t.status) ? { ...t, status } : t,
        ),
      });
    if (running) tell(["waiting", "working"], "stopping");
    try {
      await request(this.options, `/chats/${this.id}/cancel`, {});
    } catch (e) {
      tell(["stopping"], "working");
      throw e;
    }
  }

  /** Stops listening. The conversation goes on. */
  close() {
    this.stop.abort();
    this.update({ connected: false });
  }

  private update(change: Partial<ChatState>) {
    this.state = { ...this.state, ...change };
    for (const listener of [...this.subscribers]) listener();
  }

  private receive(event: ChatEvent) {
    if (event.id <= this.last) return;
    this.last = event.id;
    const turns = reduceChat(this.state.turns, event);
    this.update({ turns, running: turns.at(-1)?.status !== "done" });
  }

  /**
   * The edit server tells of a draft on another connection. A turn only ends here once its last
   * step is known, or else a draft could be saved that is not the one it became.
   */
  private async caughtUp(event: ChatEvent) {
    if (event.type !== "done" || !event.after) return;
    const { epoch, seq } = event.after;
    if (this.client.state?.epoch === epoch) await this.client.reached(seq);
  }

  private async follow() {
    const { signal } = this.stop;
    while (!signal.aborted) {
      try {
        await this.stream(signal);
      } catch {
        // Try again below.
      }
      if (signal.aborted) return;
      this.update({ connected: false });
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  // `EventSource` would do the same, but only in a browser.
  private async stream(signal: AbortSignal) {
    const { url = PATH, fetch: send = fetch } = this.options;
    const response = await send(
      `${url}/chats/${this.id}/events?after=${this.last}`,
      { signal },
    );
    if (response.status === 404) return this.close();
    if (!response.ok || !response.body) return;
    this.update({ connected: true });
    const reader = response.body
      .pipeThrough(new TextDecoderStream())
      .getReader();
    let text = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      text += value;
      const messages = text.split("\n\n");
      text = messages.pop()!;
      for (const message of messages) {
        const data = message.split("\n").find((l) => l.startsWith("data: "));
        if (!data) continue;
        const event: ChatEvent = JSON.parse(data.slice(6));
        await this.caughtUp(event);
        if (signal.aborted) return;
        this.receive(event);
      }
    }
  }
}

async function handOver(
  client: StudioClient,
  options: AgentOptions,
  { chat, session, task, waits, after }: Started,
  prompt: string,
  scope: Permissions,
) {
  if (task) return;
  try {
    // Or else the draft that the agent took back is still in the way of the next one.
    if (after && client.state?.epoch === after.epoch)
      await client.reached(after.seq);
    if (waits) {
      // The draft is older than the session of the agent, which it gets now.
      const { seq } = await client.call("task.continue", {
        task: waits,
        actor: session,
      });
      return await client.reached(seq);
    }
    await delegateTask(client, { summary: prompt, actor: session, scope });
  } catch (e) {
    // For example, somebody else edits the file.
    await request(options, `/chats/${chat}/cancel`, {}).catch(() => {});
    throw e;
  }
}

/**
 * Starts a conversation about a screen. The task is handed over by this page's own session, which
 * then is the one to review it. `scope` usually is `defaultScope(selection)`.
 */
export async function startChat(
  client: StudioClient,
  { prompt, scope, ...extras }: { prompt: string; scope: Permissions } & Extras,
  options: AgentOptions = {},
) {
  const body = { ...extras, prompt, approver: client.session };
  const started = await request<Started>(options, "/chats", body);
  const chat = new Chat(client, started.chat, options);
  try {
    await chat.seen(started.turn);
    await handOver(client, options, started, prompt, scope);
  } catch (e) {
    chat.close();
    throw e;
  }
  return chat;
}

export const sendMessage = (
  chat: Chat,
  prompt: string,
  scope: Permissions,
  extras?: Extras,
) => chat.send(prompt, scope, extras);
export const cancelChat = (chat: Chat) => chat.cancel();

/**
 * The task a turn worked on, while the server knows it. A restarted server gives its IDs out again,
 * so the task also has to be about what a turn asked for.
 */
export function taskOfTurn(
  state: ServerState,
  turns: ChatTurn[],
  { task: id, turn }: ChatTurn,
) {
  const task = id ? state.tasks.find((t) => t.id === id) : undefined;
  const asked = (t: ChatTurn) =>
    t.task === id && t.turn <= turn && shorten(t.prompt) === task?.summary;
  return turns.some(asked) ? task : undefined;
}

/** The task of the last turn, if it is still open. */
export function openTask(client: StudioClient, { turns }: ChatState) {
  const last = turns.filter((t) => t.task).at(-1);
  const task = last && client.state && taskOfTurn(client.state, turns, last);
  return task && isActive(task) ? task : undefined;
}
