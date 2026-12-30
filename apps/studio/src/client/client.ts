import {
  StudioError,
  type OperationName,
  type Params,
  type Result,
  type ServerMessage,
  type SessionKind,
} from "./protocol";
import { reduce, type ServerState } from "./state";

/** Remembers the session, so that a reload continues it. */
export type KeyStore = { load(): string | null; save(value: string): void };

export type ClientOptions = {
  /** Where the server is, such as `/__nox/server`. A function is asked before every request. */
  url: string | (() => string);
  /** Only for clients that talk to the server directly. A browser goes through Vite, which adds it. */
  token?: () => string;
  /** Shown to other people. */
  label: string;
  kind?: SessionKind;
  store?: KeyStore;
  /** Lets the server end the session when it has no task and sends nothing for this long. */
  idleMs?: number;
  fetch?: typeof fetch;
  /**
   * Whether the page is about to load again. It then does not come back to the server, because the
   * next page saves what waits, and an edit that both of them send looks like one of somebody else.
   */
  leaves?: () => boolean;
};

export type Status = "connecting" | "ready" | "closed";
export type ClientMessage = ServerMessage | { type: "status"; status: Status };

const PROTOCOL = "nox-studio.v1";
const RETRIES = 5;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Reply = {
  ok: boolean;
  requestId: string | null;
  epoch: string;
  seq: number;
  result?: unknown;
  error?: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
};
export type Answer<O extends OperationName> = Result<O> & {
  /** The last event this answer may depend on. See `StudioClient.reached`. */
  seq: number;
};

/** One session on the edit server, with a live copy of the server's state. */
export class StudioClient {
  status: Status = "connecting";
  /** Undefined until the first snapshot arrived. */
  state: ServerState | undefined;
  /** The ID of this session. It changes when the server restarts. */
  session = "";
  private key: string | null = null;
  private socket: WebSocket | undefined;
  /** The key that the server does not know any more. */
  private last: string | undefined;
  private listeners = new Set<(message: ClientMessage) => void>();
  /** What the server had done with its latest answer to this client. */
  private answered: { epoch: string; seq: number } | undefined;
  private ready: Promise<void> | undefined;

  constructor(private options: ClientOptions) {
    const [session, key] = options.store?.load()?.split(" ") ?? [];
    if (session && key) {
      this.session = session;
      this.key = key;
    }
  }

  /** Opens or resumes the session and subscribes. Afterwards it reconnects by itself. */
  connect() {
    this.ready ??= new Promise((resolve, reject) => {
      const stop = this.listen((message) => {
        if (message.type !== "status" || message.status === "connecting")
          return;
        stop();
        if (message.status === "ready") resolve();
        else reject(new StudioError("closed", "The client was closed."));
      });
      void this.run();
    });
    return this.ready;
  }

  /** Called after `state` or `status` changed. Returns a function that stops listening. */
  listen(listener: (message: ClientMessage) => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Sends a request. After a network failure the same request is sent again, which is safe. */
  async call<O extends OperationName>(
    op: O,
    params: Params<O>,
  ): Promise<Answer<O>> {
    const requestId = crypto.randomUUID();
    const body = JSON.stringify({ requestId, op, params });
    for (let attempt = 1; ; attempt++) {
      const reply = await this.post(body);
      if (reply?.ok) {
        const { epoch, seq, result } = reply;
        if (this.answered?.epoch !== epoch || this.answered.seq < seq)
          this.answered = { epoch, seq };
        return { ...(result as Result<O>), seq };
      }
      if (reply?.error) {
        const { code, message, details } = reply.error;
        // Reconnecting opens a new session.
        if (code === "session_invalid" && op !== "state.read") {
          const { socket } = this;
          this.socket = undefined;
          this.become("connecting");
          socket?.close();
        }
        throw new StudioError(code, message, details, reply.seq);
      }
      if (attempt === RETRIES || this.status === "closed")
        throw new StudioError(
          "unavailable",
          "The edit server does not answer.",
        );
      await wait(100 * 2 ** attempt);
    }
  }

  /** Resolves when `state` includes event `seq`, or a newer server run. */
  async reached(seq: number) {
    const epoch = this.state?.epoch;
    const done = () =>
      this.status === "closed" ||
      (!!this.state && (this.state.epoch !== epoch || this.state.seq >= seq));
    if (done()) return;
    await new Promise<void>((resolve) => {
      const stop = this.listen(() => {
        if (!done()) return;
        stop();
        resolve();
      });
    });
  }

  /**
   * Resolves when `state` includes everything that this client was told to have done. An answer can
   * come long before its events.
   */
  async caughtUp() {
    const { epoch, seq } = this.answered ?? {};
    if (seq !== undefined && this.state?.epoch === epoch)
      await this.reached(seq);
  }

  /** Stops listening. With `end`, the server also forgets the session and its leases. */
  async close({ end = false } = {}) {
    if (end && this.key && this.status === "ready")
      await this.call("session.close", {}).catch(() => {});
    this.become("closed");
    this.socket?.close();
  }

  /** Tells another part of the dev server which session asks. */
  get credentials() {
    return this.key ?? "";
  }

  private get url() {
    const { url } = this.options;
    const base = typeof url === "function" ? url() : url;
    return new URL(base, globalThis.location?.href).href.replace(/\/$/, "");
  }

  // Undefined if there was no answer from the server itself, for example while Vite restarts it.
  private async post(body: string): Promise<Reply | undefined> {
    const { token, fetch: send = fetch } = this.options;
    try {
      const response = await send(this.url + "/v1/rpc", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(this.key && { "x-nox-session": this.key }),
          ...(token && { authorization: "Bearer " + token() }),
        },
        body,
      });
      const reply: Reply = await response.json();
      return typeof reply.epoch === "string" ? reply : undefined;
    } catch {
      return undefined;
    }
  }

  private become(status: Status) {
    if (this.status === "closed" || this.status === status) return;
    this.status = status;
    this.emit({ type: "status", status });
  }

  private emit(message: ClientMessage) {
    for (const listener of [...this.listeners]) listener(message);
  }

  private async run() {
    let delay = 100;
    while (this.status !== "closed") {
      try {
        await this.stay();
        await this.identify();
        // The page can find out only now that the dev server was gone.
        await this.stay();
        await this.stream(() => {
          delay = 100;
        });
      } catch {
        // Try again below.
      }
      this.become("connecting");
      await wait(delay);
      delay = Math.min(delay * 2, 3000);
    }
  }

  /** Resolves unless the page is about to load again. */
  private async stay() {
    while (this.options.leaves?.() && this.status !== "closed") await wait(200);
  }

  /** Keeps the session if the server still knows it, or else opens one. */
  private async identify() {
    if (this.key) {
      try {
        await this.call("state.read", {});
        return;
      } catch (e) {
        if (!(e instanceof StudioError) || e.code !== "session_invalid")
          throw e;
        this.last = this.key;
        this.key = null;
      }
    }
    const { kind = "human", label, store, idleMs } = this.options;
    const { session, key } = await this.call("session.open", {
      kind,
      label,
      ...(idleMs && { idleMs }),
      // To go on with the history and the drafts, also after a restart.
      ...(this.last && { resume: this.last }),
    });
    this.last = undefined;
    this.session = session.id;
    this.key = key;
    store?.save(`${session.id} ${key}`);
  }

  /** Follows one connection until it ends. */
  private stream(connected: () => void) {
    return new Promise<void>((resolve) => {
      const url = this.url.replace(/^http/, "ws") + "/v1/events";
      // A browser cannot set headers here. The server answers with the first protocol only.
      const { token } = this.options;
      const socket = new WebSocket(url, [
        PROTOCOL,
        "session." + this.key,
        ...(token ? ["token." + token()] : []),
      ]);
      this.socket = socket;
      if (this.status === "closed") socket.close();
      socket.onclose = () => resolve();
      socket.onmessage = ({ data }) => {
        // Messages can still arrive after `close`.
        if (this.socket !== socket || this.status === "closed") return;
        const message: ServerMessage = JSON.parse(String(data));
        const next = reduce(this.state, message);
        if (!next) {
          // An event is missing. A new connection starts with a snapshot.
          this.socket = undefined;
          socket.close();
          return;
        }
        this.state = next;
        this.emit(message);
        if (message.type === "snapshot") {
          connected();
          this.become("ready");
        }
      };
    });
  }
}
