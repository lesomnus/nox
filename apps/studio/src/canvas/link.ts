import {
  fetchVersion,
  knownVersion,
  type ScreenVersion,
} from "../client/version";
import {
  addressFor,
  screenOrigin,
  type Box,
  type Envelope,
  type FrameState,
  type FromFrame,
  type Live,
  type Moved,
  type Page,
  type SentSnapshot,
  type Snapshot,
  type ToFrame,
  type Trial,
} from "../frame/protocol";
import { boot } from "../client/boot";
import { gestureActive } from "./gesture";
import {
  heightDuring,
  heightFor,
  Mirror,
  newHeight,
  type Height,
} from "./mirror";

export type Heard = Exclude<
  FromFrame,
  {
    type:
      | "document"
      | "ready"
      | "snapshot"
      | "moved"
      | "measured"
      | "copied"
      | "captured"
      | "failed";
  }
>;
export type LinkEvents = {
  /** New measurements, with the version they belong to. */
  measured(link: FrameLink, version: ScreenVersion | undefined): void;
  /** A drag moved elements that something is drawn on. */
  moved(link: FrameLink): void;
  failed(
    link: FrameLink,
    revision: string,
    message: string,
    given?: readonly string[],
  ): void;
  heard(link: FrameLink, message: Heard): void;
  /** The frame got another height. */
  resized(): void;
};
/** An answer that takes longer does not come. The last measurements have to do. */
const PATIENCE_MS = 1000;
/** A position of a drag that a frame does not answer does not keep back the next one for longer. */
const FOLLOW_MS = 500;
const CAPTURE_MS = 15_000;
type CapturedMessage = Extract<FromFrame, { type: "captured" }>;

const briefly = (message: FromFrame) => {
  const { type } = message;
  const { file, revision } =
    type === "snapshot" || type === "measured" ? message.snapshot : {};
  return { type, file, revision, at: Math.round(performance.now()) };
};

/** Every element has a box, and so have the texts next to something else. */
const boxCount = ({ nodes }: Page) =>
  nodes.reduce((sum, { spots = 0 }) => sum + 1 + spots, 0);

/** The connection to the document in one frame. */
export class FrameLink {
  mirror: Mirror | undefined;
  height: Height = newHeight;
  /** The focus is in a text field of the app. */
  typing = false;
  /** The screen that the person could use in this document, which keeps what they did there. */
  private used: string | undefined;
  private ready = false;
  /** A document of Studio said that it is here, and the event about its load is still to come. */
  private own = false;
  /** Runs while a document loaded that did not say so yet. */
  private strange = 0;
  /** The document is new and has not told how it looks, so there is nothing to see in it. */
  private empty = false;
  private state: FrameState | undefined;
  private sent = "";
  /** The position of a drag that the frame draws now, and the one that follows it. */
  private flying: { watch: readonly number[]; timer: number } | undefined;
  private next: (() => Omit<Live, "serial">) | undefined;
  /** The elements that the document told about last. */
  private page: Page | undefined;
  /** The page may have changed since its height was found out. */
  private stale = false;
  private waiting = new Map<number, (trials: (Box | null)[]) => void>();
  private captures = new Map<
    number,
    { copied: () => void; done: (message?: CapturedMessage) => void }
  >();
  private keys = 0;
  /** The last measurements, if nobody knew their version. */
  private unknown: Snapshot | undefined;
  /** Snapshots are taken over in their order, also if one waits for its version. */
  private queue: Promise<unknown> | undefined;

  constructor(
    readonly index: number,
    readonly iframe: HTMLIFrameElement,
    private events: LinkEvents,
  ) {
    window.addEventListener("message", this.receive);
    iframe.addEventListener("load", this.loaded);
  }

  close() {
    window.removeEventListener("message", this.receive);
    this.iframe.removeEventListener("load", this.loaded);
    clearTimeout(this.strange);
    this.settle();
    for (const { done } of [...this.captures.values()]) done();
  }

  /** Whether the frame shows the screen, maybe not at its final height yet. */
  get drawn() {
    return !!this.mirror && !this.empty;
  }

  /** Whether the frame shows the screen at its final height. */
  get settled() {
    const { snapshot } = this.mirror ?? {};
    // The first document has nothing in it.
    return (
      this.drawn &&
      !!snapshot?.revision &&
      snapshot.viewport === this.height.viewport
    );
  }

  /** Forgets the screen, because the frame shows another one from now on. */
  reset() {
    clearTimeout(this.flying?.timer);
    this.next = this.flying = undefined;
    this.mirror = undefined;
    this.height = newHeight;
    this.typing = false;
    this.stale = false;
    this.unknown = undefined;
    this.settle();
    this.events.resized();
  }

  /**
   * Draws a position of a drag. If the frame still draws the last one, only the latest position
   * follows when it is done.
   */
  live(next: () => Omit<Live, "serial">) {
    if (!this.ready || !this.mirror) return;
    this.next = next;
    if (!this.flying) this.fly();
  }
  private fly() {
    const { next, mirror } = this;
    this.next = this.flying = undefined;
    if (!next || !mirror) return;
    const { plans, watch, typed } = next();
    const { serial } = mirror.snapshot;
    const timer = window.setTimeout(() => {
      this.events.moved(this);
      this.fly();
    }, FOLLOW_MS);
    this.flying = { watch, timer };
    // The next state has to be sent, whatever was sent before.
    this.sent = "";
    this.post({ type: "live", live: { plans, watch, typed, serial } });
  }
  private landed(moved: Moved) {
    const { flying, mirror } = this;
    if (!flying) return;
    clearTimeout(flying.timer);
    if (mirror && moved.serial === mirror.snapshot.serial) {
      mirror.follow(flying.watch, moved);
      const { height } = this;
      if (moved.content !== undefined && mirror.snapshot.rendered)
        this.height = heightDuring(height, moved.content);
      if (this.height.viewport !== height.viewport) this.events.resized();
    }
    this.events.moved(this);
    this.fly();
  }

  show(state: FrameState) {
    this.state = state;
    this.noteUse();
    this.next = undefined;
    if (!this.ready) return;
    const text = JSON.stringify(state);
    if (text === this.sent) return;
    this.sent = text;
    this.post({ type: "state", state });
    this.stale = true;
    // The page alone does not tell when less would do.
    if (this.height.fluid && !gestureActive()) void this.measure();
  }

  /** Loads a new document with a screen, whatever the last one does. */
  replace(file: string) {
    this.reset();
    this.iframe.src = screenOrigin(location) + addressFor(file);
  }

  private noteUse() {
    if (!this.state) return;
    const { design, passing, file } = this.state;
    // Nobody sees the spare frame.
    if ((!design || passing) && this.index >= 0) this.used = file;
    // Another screen begins anew, and so does this one when it comes back.
    else if (this.used !== file) this.used = undefined;
  }
  /** What the screen shows can come from the person and not from its code. */
  get wasUsed() {
    return !!this.used;
  }

  post(message: ToFrame) {
    const envelope: Envelope<ToFrame> = { nox: message };
    this.iframe.contentWindow?.postMessage(envelope, screenOrigin(location));
  }

  /**
   * Waits for measurements that include everything drawn until now, and for what elements would
   * measure with other values.
   */
  measure(trials: Trial[] = []): Promise<(Box | null)[]> {
    if (!this.ready || !this.mirror)
      return Promise.resolve(trials.map(() => null));
    const key = ++this.keys;
    this.post({ type: "measure", key, trials });
    return new Promise((resolve) => {
      const timer = setTimeout(() => answer([]), PATIENCE_MS);
      const answer = (found: (Box | null)[]) => {
        clearTimeout(timer);
        this.waiting.delete(key);
        resolve(trials.map((_, i) => found[i] ?? null));
      };
      this.waiting.set(key, answer);
    });
  }

  /**
   * A picture of the page. The code of the screen could have made it up. `copied` tells that a
   * change of the page does not matter to it any more, which is long before it is drawn. Without
   * an answer, the page has gone and another one takes its place.
   */
  capture(
    asked: {
      width: number;
      node?: string;
      classes?: string[];
      open?: string[];
      layout?: boolean;
      rules?: boolean;
      instance?: number;
    },
    copied = () => {},
  ): Promise<CapturedMessage | undefined> {
    const key = ++this.keys;
    this.post({ type: "capture", key, ...asked });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.captures.delete(key);
        reject(new Error("The screen did not answer."));
      }, CAPTURE_MS);
      const done = (message?: CapturedMessage) => {
        clearTimeout(timer);
        this.captures.delete(key);
        resolve(message);
      };
      this.captures.set(key, { copied, done });
    });
  }

  /** A version was announced, which can be the one that nobody knew. */
  announced() {
    const { unknown } = this;
    const version = unknown && knownVersion(unknown.revision);
    if (version) this.accept(unknown, version, () => {});
  }

  private settle() {
    for (const answer of [...this.waiting.values()]) answer([]);
  }

  private loaded = () => {
    clearTimeout(this.strange);
    const { own } = this;
    this.own = false;
    if (own) return;
    // The message of a document can come a moment after the event about it.
    this.strange = window.setTimeout(() => {
      this.strange = 0;
      // The app got away. Its page has another origin, so nothing else is known about it.
      if (this.iframe.isConnected)
        this.iframe.src = screenOrigin(location) + "/";
    }, 500);
  };

  private receive = (e: MessageEvent<Envelope<FromFrame>>) => {
    if (
      e.source !== this.iframe.contentWindow ||
      e.origin !== screenOrigin(location)
    )
      return;
    const message = e.data?.nox;
    if (message && boot) boot.heard = briefly(message);
    switch (message?.type) {
      case undefined:
        return;
      case "document":
        // The next load can come at once, so each one counts by itself.
        this.own = !this.strange;
        clearTimeout(this.strange);
        this.strange = 0;
        this.empty = true;
        this.ready = this.typing = false;
        this.used = undefined;
        this.noteUse();
        clearTimeout(this.flying?.timer);
        this.flying = this.next = undefined;
        this.sent = "";
        this.page = undefined;
        this.settle();
        for (const { done } of [...this.captures.values()]) done();
        return this.events.resized();
      case "ready":
        this.ready = true;
        if (this.state) this.show(this.state);
        return;
      case "snapshot":
        return this.take(message.snapshot);
      case "moved":
        return this.landed(message.moved);
      case "measured": {
        const { key, snapshot, trials } = message;
        return this.take(snapshot, () => this.waiting.get(key)?.(trials));
      }
      case "copied":
        return this.captures.get(message.key)?.copied();
      case "captured":
        return this.captures.get(message.key)?.done(message);
      case "failed":
        return this.events.failed(
          this,
          String(message.revision),
          String(message.message),
          Array.isArray(message.given) ? message.given.map(String) : undefined,
        );
      case "focus":
        this.typing = message.typing;
    }
    this.events.heard(this, message);
  };

  private take(sent: SentSnapshot, done = () => {}) {
    const page = (this.page = sent.page ?? this.page);
    // It never told about them, so it is not a frame of Studio that speaks.
    if (!page || sent.boxes?.length !== boxCount(page) * 4) return done();
    // The frame has not heard yet that another screen is open, and Vite forgot this one.
    if (!this.isOpen(sent)) return done();
    const snapshot: Snapshot = { ...sent, page };
    const { revision } = snapshot;
    const version = knownVersion(revision);
    if (!this.queue && (version || !revision))
      return this.accept(snapshot, version, done);
    const turn = Promise.resolve(this.queue)
      .then(() => knownVersion(revision) ?? fetchVersion(revision))
      .then((version) => {
        if (this.queue === turn) this.queue = undefined;
        this.accept(snapshot, version, done);
      });
    this.queue = turn;
  }

  private isOpen({ file, component }: Pick<Snapshot, "file" | "component">) {
    const { state } = this;
    return file === state?.file && component === state.component?.key;
  }

  private accept(
    snapshot: Snapshot,
    version: ScreenVersion | undefined,
    done: () => void,
  ) {
    if (!this.isOpen(snapshot)) return done();
    // The frame made it up, or Vite is about to announce the version again.
    if (snapshot.revision && !version) {
      this.unknown = snapshot;
      return done();
    }
    this.unknown = undefined;
    if (snapshot.revision !== this.mirror?.revision) this.stale = true;
    this.mirror = new Mirror(this.index, snapshot);
    this.empty = false;
    // A frame that tries another height during a drag would flicker.
    const again =
      this.stale &&
      !gestureActive() &&
      snapshot.viewport === this.height.viewport;
    if (again) this.stale = false;
    const now = performance.now();
    const height = heightFor(this.height, snapshot, now, again);
    const changed =
      height.viewport !== this.height.viewport ||
      height.shown !== this.height.shown;
    this.height = height;
    this.events.measured(this, version);
    boot?.step("frame");
    if (changed) this.events.resized();
    done();
  }
}
