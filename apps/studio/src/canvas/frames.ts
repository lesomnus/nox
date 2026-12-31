import { askAround } from "../state/around";
import {
  knownVersion,
  latestVersion,
  type ScreenVersion,
} from "../client/version";
import { modifiers, reservedKey } from "../frame/keys";
import type { Input } from "../frame/protocol";
import { addBlocked } from "../state/blocked";
import {
  getSession,
  getState,
  setState,
  showScreen,
  showsExport,
  showsPlace,
} from "../state/store";
import { until } from "./capture";
import { dom, touchGeometry } from "./dom";
import { explainLoad } from "./explain";
import { gestureActive } from "./gesture";
import { moved } from "./follow";
import type { FrameLink, Heard, LinkEvents } from "./link";
import { draw } from "./preview";
import { closeSpare } from "./spare";
import { framesMeasured } from "./view";

/** The version each frame showed without an error, to tell the edit server once. */
const rendered = new WeakMap<FrameLink, string>();

/** Take over what the frame that is being edited shows. The rest of Studio follows it. */
function adopt(link: FrameLink, version: ScreenVersion | undefined) {
  if (link.index !== getState().frame) return;
  const {
    revision,
    shows,
    place,
    hasShell,
    rendered: works,
  } = link.mirror!.snapshot;
  if (revision) showsExport(shows === undefined ? undefined : String(shows));
  if (revision) showsPlace(place, hasShell);
  const { model } = getState();
  const late = ahead?.past.includes(revision) && revision !== latestVersion();
  // It draws what it began to load, and hears of the version that is shown in a moment.
  if (late && ahead && ahead.revision === model.revision) {
    ahead.until ??= Date.now() + CATCH_UP_MS;
    const rest = ahead.until - Date.now();
    if (rest > 0) return void setTimeout(adoptActive, rest);
  }
  ahead = undefined;
  if (version && revision !== model.revision) showScreen(version);
  // One that fails may miss what is around it in the app.
  if (revision) askAround(getState().model.file);
  if (works && getState().given) setState({ given: undefined });
  if (!works) return void rendered.delete(link);
  if (rendered.get(link) === revision) return;
  rendered.set(link, revision);
  getSession().renderSucceeded(revision);
}
const versions = new WeakMap<FrameLink, ScreenVersion>();
const CATCH_UP_MS = 10_000;
/**
 * The version that Studio went on with before the frame had drawn anything. A frame that draws
 * another one first, and does not get there in time, counts as it is.
 */
let ahead:
  | {
      revision: string;
      /** What Studio showed before, which the frame can still draw. */
      past: readonly string[];
      until?: number;
    }
  | undefined;
/** Whether the frame that is being edited has any layer of the screen in it. */
export const drawsScreen = () =>
  !!dom.link?.mirror?.nodes.some((node) => node.id);
/**
 * The rest of Studio follows what the canvas shows. A screen that cannot be loaded never gets
 * there, and then the file itself counts.
 */
export function followFile() {
  if (!dom.link || drawsScreen()) return;
  const { model } = getState();
  const version = knownVersion(latestVersion());
  if (version?.model.file !== model.file) return;
  const { revision } = version.model;
  if (revision === model.revision) return;
  ahead = { revision, past: [...(ahead?.past ?? []), model.revision] };
  showScreen(version);
}
/** The frame that is being edited changed, and may show another version than the last one. */
export function adoptActive() {
  const { link } = dom;
  if (link?.mirror) adopt(link, versions.get(link));
}

const SETTLE_MS = 3000;
/** When the last screen came, until its layout is there. */
let came = 0;
/** Whether another screen came whose elements have no place yet. One that is broken never gets any. */
export function screenSettles() {
  if (dom.link?.settled || Date.now() - came > SETTLE_MS) came = 0;
  return !!came;
}
/** Ends once the elements of the open screen have their place, or never get one. */
export async function whenSettled() {
  while (screenSettles()) await new Promise((done) => setTimeout(done, 20));
}
/** Every frame goes on with another screen. */
export function resetFrames() {
  came = Date.now();
  ahead = undefined;
  closeSpare();
  for (const link of dom.links) {
    if (!link) continue;
    rendered.delete(link);
    versions.delete(link);
    link.reset();
  }
}

/** Text of the app has the focus. */
export const typingInScreen = () =>
  dom.links.some(
    (link) => link?.typing && document.activeElement === link.iframe,
  );
const inFrame = () =>
  dom.links.some((link) => link?.iframe === document.activeElement);
/** Take the keyboard back from the app. */
export function leaveScreen() {
  if (inFrame()) dom.viewport?.focus({ preventScroll: true });
}
/**
 * While designing, the app has the keyboard only after a click with Ctrl/Cmd+Alt led into it. It
 * can take it at any other time, for example when an edit removes what had the focus, and then
 * every shortcut would do nothing. It goes back to where it was.
 */
export function keepKeyboard() {
  let last: HTMLElement | undefined;
  const enter = ({ target }: FocusEvent) => {
    if (target instanceof HTMLElement && !(target instanceof HTMLIFrameElement))
      last = target;
  };
  const back = () => {
    const { mode, passing } = getState();
    if (mode !== "design" || passing) return;
    const known = last?.isConnected && !last.matches(":disabled");
    (known ? last : dom.viewport)?.focus({ preventScroll: true });
  };
  // The browser tells where the focus is after the event.
  const leave = () => setTimeout(() => inFrame() && back());
  taken = back;
  document.addEventListener("focusin", enter, true);
  window.addEventListener("blur", leave);
  return () => {
    taken = () => {};
    document.removeEventListener("focusin", enter, true);
    window.removeEventListener("blur", leave);
  };
}
/** A frame has the keyboard, which an inert one does not show on this page. */
let taken = () => {};

/** Keys and the pointer over the app, as if the app was part of this page. */
function repeat({ iframe }: FrameLink, input: Input) {
  const { mode, passing } = getState();
  if ("key" in input) {
    const known =
      modifiers.includes(input.key) ||
      (input.key === "Escape" ? gestureActive() : reservedKey(input));
    if (!known) return;
    iframe.dispatchEvent(
      new KeyboardEvent(input.kind, {
        ...input,
        bubbles: true,
        cancelable: true,
      }),
    );
    return;
  }
  const r = iframe.getBoundingClientRect();
  const scale = r.width / iframe.offsetWidth || 1;
  const event = {
    ...input,
    bubbles: true,
    cancelable: true,
    clientX: r.x + input.x * scale,
    clientY: r.y + input.y * scale,
  };
  if (input.kind === "wheel")
    return void iframe.dispatchEvent(new WheelEvent("wheel", event));
  // In Preview the pointer belongs to the app, except for panning.
  const panning = input.kind === "pointerdown" && input.button === 1;
  if (
    mode === "design"
      ? !passing && !gestureActive()
      : !panning && !gestureActive()
  )
    return;
  iframe.dispatchEvent(
    new PointerEvent(input.kind, { ...event, isPrimary: true }),
  );
}

function heard(link: FrameLink, message: Heard) {
  if (message.type === "input") repeat(link, message.input);
  // The app's focus moves like any other focus. See `useModifiers`.
  else if (message.type === "focus") {
    if (message.held) taken();
    if (!message.typing)
      link.iframe.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  } else if (message.type === "blur") window.dispatchEvent(new Event("blur"));
  else if (message.type === "navigate") {
    const { url, newTab } = message;
    setState({ away: { url: String(url), newTab: !!newTab } });
  } else if (message.type === "blocked")
    addBlocked(message.url, message.directive);
}

export const linkEvents: LinkEvents = {
  measured(link, version) {
    const before = versions.get(link);
    if (version) versions.set(link, version);
    adopt(link, version);
    // What is drawn on a version has to be named the way that version does.
    if (before?.model.revision !== version?.model.revision) draw();
    touchGeometry();
    framesMeasured();
  },
  moved,
  failed(link, revision, message, given) {
    if (link.index === getState().frame) setState({ given });
    if (ahead && drawsScreen()) {
      // It will not get any further, so what it shows counts.
      ahead = undefined;
      adoptActive();
    }
    rendered.delete(link);
    followFile();
    const session = getSession();
    const failing = revision || session.getState().revision;
    void explainLoad(message, getState().model.file).then(
      ({ message, line }) => {
        // It can work by now, or be about another screen.
        if (rendered.has(link) || getSession() !== session) return;
        session.renderFailed(failing, new Error(message), line);
      },
    );
  },
  heard,
  resized() {
    touchGeometry();
    framesMeasured();
  },
};

/** Render the version on the canvas once more, for example after a click made it throw. */
export const retry = () => {
  for (const link of dom.links) link?.post({ type: "retry" });
};
const startOver = () => {
  closeSpare();
  for (const link of dom.links) link?.post({ type: "reload" });
};
/**
 * Loads every document anew because of another network policy. This page does it, since code that
 * runs under the last one could ignore a message about it.
 */
export function replaceFrames() {
  setState({ blocked: [] });
  closeSpare();
  const { file } = getState().model;
  for (const link of dom.links) link?.replace(file);
}
/** Loads the screen anew in every frame, for what the running app keeps or left behind. */
export const reloadFrames = () => {
  setState({ blocked: [] });
  startOver();
};
/**
 * Does that once the frames are back at the version before a draft. What its code put on the page,
 * or started, does not go with the code.
 */
export const leaveCode = () =>
  until(() => {
    const { model, edit } = getState();
    return (
      model.revision === edit.revision &&
      dom.links.every((l) => l?.mirror?.snapshot.revision === model.revision)
    );
  }, "The screen before the draft did not come.").then(startOver, startOver);
