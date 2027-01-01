// The document inside a frame. It runs the screen and nothing of Studio: the edit server, the
// session and the files are out of its reach. See `protocol.ts`.
import "./violations";
import { loaded } from "../client/light-react";
import "./hook";
import "./endless";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  ThemeProvider,
  type ThemePreference,
  type ThemeStorage,
  UIProvider,
} from "@lesomnus/nox";
import { usesNox } from "@studio-nox";
import type { Layer } from "../../../../tooling/catalog";
import { boot } from "../client/boot";
import { holdDevices } from "./devices";
import {
  connected,
  keepFresh,
  routesOfScreen,
  screenNow,
  VERSION_EVENT,
} from "../client/fresh";
import { selectorOf } from "../client/overlay";
import { ScreenBoundary } from "../client/react";
import {
  evaluated,
  evaluatedModel,
  followScreen,
  settleScreen,
  type Follower,
  type RunningScreen,
  type ScreenHost,
} from "../client/screen";
import {
  componentExamplesOf,
  examplesOf,
  exportOf,
  giveHandlers,
  givePlace,
  giveProps,
  giveRoutes,
  loadParents,
  setupOf,
  hasShell,
  keepsWrapper,
  loadSetup,
  placeOf,
  showAlone,
  type ScreenModule,
} from "../client/setup";
import type { SentVersion } from "../client/version";
import { isInline } from "../state/nesting";
import { followLayer } from "../state/tree";
import { forgetClasses, unstyled, withoutShown } from "./classes";
import { decidingOf, forgetRules } from "./conditional";
import { draw, tryOut, undraw } from "./draw";
import { canDraw, clearLive, drawLive, isLive, setTyping } from "./live";
import { keepProps, propsOf, unpack } from "./given";
import { propsAt, ROOTS } from "./instances";
import { forwardInput, holdFocus, holdNavigation } from "./input";
import {
  checkAgain,
  checkLooks,
  forgetLook,
  forgetLooks,
  forgetTokens,
  isMeasured,
  looksOf,
  measureSome,
  sameSnapshot,
  serialNow,
  takeSnapshot,
} from "./measure";
import { holdMenus, keepOpen, openedNow } from "./opened";
import { dressPage, themeForPage } from "./page-theme";
import { forgetValues, refuseValues, showValues } from "./values";
import { settle } from "./settle";
import { refreshStyles, showStyles, someHidden } from "./sheets";
import { Traces } from "./traces";
import {
  addressFor,
  IMPORT_EVENT,
  SAVED_QUERY,
  SCREEN_MODULE,
  SCREEN_QUERY,
  type Alone,
  type Envelope,
  type FrameState,
  type FromFrame,
  type Live,
  type Page,
  type Plan,
  type SentSnapshot,
  type Snapshot,
  type ToFrame,
} from "./protocol";

loaded();
boot?.step("modules");

/** Nothing in these messages is secret. */
const post = (message: FromFrame) =>
  parent.postMessage({ nox: message } satisfies Envelope<FromFrame>, "*");

const NAMED = "nox-screen:";
let state: FrameState | undefined;
let given: FrameState["props"];
let screen: RunningScreen;
/** The saved version that this page shows for as long as it is there, whatever the file has now. */
let saved = "";
/** The path of the screen that is open. What `screen` has can still be the one before. */
let file = firstScreen();
/** The component of it that is shown by itself. */
let alone: Alone | undefined;
/**
 * Studio names the screen in the address of a new frame, and the app never sees that. If the app or
 * Vite loads the document again, the name of the frame still tells.
 */
function firstScreen() {
  const { pathname, search, hash } = location;
  const query = new URLSearchParams(search);
  const asked = query.get(SCREEN_QUERY);
  saved = query.get(SAVED_QUERY) ?? "";
  if (asked !== null)
    history.replaceState(null, "", pathname === "/" ? "/" : pathname + hash);
  const named = window.name.startsWith(NAMED)
    ? window.name.slice(NAMED.length)
    : undefined;
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="nox-screen"]',
  )!;
  return asked ?? named ?? decodeURIComponent(meta.content);
}
/** Another screen is on its way, so nobody wants to know how the one before looks. */
let loading = true;
/** Nothing is rendered for a moment between two screens, or only what the app has around them. */
let blank: "all" | "page" | false = false;
let rendered = false;
/** How often a version failed. */
let failures = 0;
/** React shows a version that `screen` does not name yet, so nothing measured now has a name. */
let between = false;
let render = () => {};
const subscribe = (notify: () => void) => {
  render = notify;
  return () => void (render = () => {});
};
/** Rendering waits for Studio, which knows the theme. */
let begin = () => {};
const container = document.getElementById("root")!;

const host: ScreenHost = {
  getState: () => ({
    model: { revision: "", layers: [], file: "" },
    source: "",
    revision: "",
  }),
  renderSucceeded: () => void (rendered = true),
  renderFailed(revision, error) {
    if (!between && refuseValues()) {
      const now = screen;
      return queueMicrotask(() => screen === now && show({ ...now }));
    }
    rendered = false;
    failures++;
    const path = file;
    const own = setupOf(file);
    const given =
      alone || own?.render ? undefined : Object.keys(own?.props ?? {});
    const run = evaluated()?.count;
    // The next version can be there before the reason of this one is.
    const over = () => !revision && evaluated()?.count !== run;
    void Promise.all([
      reasonFor(error),
      // Code that did not run cannot name its version. Studio may not have heard of it yet.
      revision ||
        screenNow(path).then(
          (now) => now.revision,
          () => "",
        ),
    ]).then(
      ([message, revision]) =>
        path === file &&
        !over() &&
        post({ type: "failed", revision, message, given }),
    );
    touch();
  },
  hold() {
    letGo();
    if (!unwanted()) return;
    return new Promise((resolve) => {
      held.add(resolve);
      setTimeout(resolve, HOLD_MS);
    });
  },
};

/** The version that ran last is a draft of a drag that was cancelled. */
const unwanted = () => {
  const revision = evaluatedModel()?.revision ?? "";
  return !!state?.dropped.some(
    ({ base, drafts, open }) =>
      revision !== base && (open || drafts.includes(revision)),
  );
};
/** Versions that wait for the one that was there before the drag. */
const held = new Set<() => void>();
/** Something is wrong if that takes longer, and any version is better than an old one. */
const HOLD_MS = 3000;
function letGo() {
  if (!held.size || unwanted()) return;
  for (const go of held) go();
  held.clear();
}

/** What Vite could not turn into a module last. */
let refused: {
  message: string;
  id?: string;
  loc?: { file?: string; line: number };
} | void;
import.meta.hot?.on("vite:beforeUpdate", () => (refused = undefined));
for (const event of ["vite:error", IMPORT_EVENT])
  import.meta.hot?.on(event, ({ err }) => (refused = err));
/** Whether the browser did not get a module at the last try. */
let missed = false;
/** The browser says of a module that it could not be fetched, and Vite knows why. */
async function reasonFor(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  missed = /dynamically imported module|importing a module/i.test(message);
  if (!missed) return message;
  if (!refused) await new Promise((resolve) => setTimeout(resolve, 300));
  if (!refused) return message;
  const { message: reason, loc } = refused;
  const file = loc?.file?.split("/").at(-1);
  const [line] = reason.replace(/\u001b\[\d+m/g, "").split("\n");
  return file ? `${line} (${file}, line ${loc!.line})` : line;
}

let slot: ReturnType<typeof draw>;
/** What is open for a picture only. */
let shown: readonly string[] = [];
function planFor(revision: string) {
  const plan = state?.plans.find((p) => p.revision === revision);
  return plan && { ...plan, commands: withoutShown(plan.commands) };
}
/** Draws on the version that is shown, which React may be `rendering`. Without a plan for it, one is on its way. */
function redraw(rendering = false) {
  if (between || loading) return;
  const { revision } = screen.model;
  const plan = planFor(revision);
  if (plan) keepOpen([...plan.opened, ...shown]);
  clearLive();
  showValues(container, plan?.commands ?? [], rendering);
  slot = draw(plan);
  outline(screen.model.layers, plan?.hidden);
}

/** When the last position of a drag was drawn on the elements themselves. */
let moved = 0;
/** Something else than the drag may have changed the page since. */
let disturbed = false;
let resting = false;
/** A drag rests for this long before the whole page is measured. Slow ones rest for longer. */
const REST_MS = 100;
const SLOW_MS = 400;
let pause = REST_MS;
/** Somebody who types thinks between two keys, and must not wait for the page then. */
const TYPING_MS = 800;
let typed = false;
function rest() {
  if (resting) return;
  resting = true;
  const wait = () => {
    const left = moved + (typed ? TYPING_MS : pause) - performance.now();
    if (left > 0) return void setTimeout(wait, left);
    resting = false;
    if (!isLive()) return;
    setTyping(false);
    report();
  };
  wait();
}
/** Draws a position of a drag, and tells where the elements are that Studio draws something on. */
function follow({ plans, serial, watch, ...live }: Live) {
  if (loading || !state) return post({ type: "moved", moved: { serial: -1 } });
  state = {
    ...state,
    plans: state.plans.map((plan) => {
      const next = plans.find((p) => p.revision === plan.revision);
      return next
        ? { ...next, opened: plan.opened, hidden: plan.hidden }
        : plan;
    }),
  };
  const plan = !between && planFor(screen.model.revision);
  const known = serial === serialNow();
  if (!plan || !canDraw(plan)) {
    redraw();
    report();
    return post({ type: "moved", moved: { serial: -1 } });
  }
  // Styles of the last state, which these replace.
  undraw();
  typed = !!live.typed;
  if (typed) showValues(container, plan.commands, false);
  setTyping(typed);
  slot = drawLive(plan, disturbed);
  disturbed = false;
  const now = performance.now();
  if (now - moved < SLOW_MS)
    pause = Math.max(
      REST_MS,
      (3 * pause + Math.min(3 * (now - moved), SLOW_MS)) / 4,
    );
  moved = now;
  // Studio no longer has the last snapshot, so the next one is news in any case.
  last = undefined;
  const ids = new Set(plan.commands.map((c) => c.id));
  post({
    type: "moved",
    moved: {
      serial,
      slot,
      ...(known && { ...measureSome(watch), looks: looksOf(ids, watch) }),
    },
  });
  // These changes are the ones just made.
  changes?.();
  rest();
}

const outlines = document.createElement("style");
outlines.dataset.noxOverlay = "";
/** An empty container without a size of its own cannot be seen, so give it one while designing. */
function outline(layers: readonly Layer[], hidden: readonly string[] = []) {
  const containers = state?.design
    ? layers.filter(
        // A style sheet decides about the size of an element with a class.
        (l) =>
          l.container &&
          !isInline(l) &&
          !(
            l.html &&
            l.fields.some(
              (f) => f.name === "className" && (f.value || f.locked),
            )
          ),
      )
    : [];
  const lacks = (layer: Layer, name: "width" | "height") => {
    const field = layer.fields.find((f) => f.name === name);
    return field?.value === "hug" || (!field?.locked && !field?.value);
  };
  const rule = (layers: Layer[], style: string) =>
    layers.length
      ? `${layers.map((l) => `[data-nox-node="${l.id}"]:empty`).join(",")}{${style}}`
      : "";
  const narrow = containers.filter((l) => lacks(l, "width"));
  const flat = containers.filter((l) => lacks(l, "height"));
  const css =
    (hidden.length
      ? `${hidden.map(selectorOf).join(",")}{display:none!important}`
      : "") +
    rule(narrow, "min-width:48px") +
    rule(flat, "min-height:32px") +
    rule(
      containers.filter((l) => narrow.includes(l) || flat.includes(l)),
      "outline:1px dashed var(--ui-shade-115,#8888);outline-offset:-1px",
    );
  if (outlines.textContent !== css) outlines.textContent = css;
  if (!outlines.isConnected) document.head.append(outlines);
}

let last: Snapshot | undefined;
let sentPage: Page | undefined;
/** The elements themselves are sent only if something else than their places changed. */
function pack(next: Snapshot): SentSnapshot {
  const { page, ...rest } = next;
  last = next;
  if (page === sentPage) return rest;
  sentPage = page;
  return next;
}
let measuring = false;
/**
 * Whether something is on its way to another place, such as a dialog that opens. Nothing tells
 * where it is meanwhile, so it is measured again and again. What never ends, such as a spinner,
 * does not count.
 */
const moves = () =>
  document.getAnimations().some(({ playState, effect }) => {
    if (playState !== "running") return false;
    if (effect?.getComputedTiming().endTime === Infinity) return false;
    return (
      !(effect instanceof KeyframeEffect) ||
      effect.getKeyframes().some((k) => Object.keys(k).some(displaces))
    );
  });
const still =
  /^(offset|computedOffset|easing|composite|opacity|visibility|overlay|outline.*|boxShadow|textShadow|fill|stroke|cursor|.*[cC]olor|background.*|backdropFilter|filter|textDecoration.*)$/;
const displaces = (property: string) => !still.test(property);
const snapshot = () => {
  changes?.();
  return takeSnapshot(container, {
    file,
    component: alone?.key,
    shows: showsNow(),
    ...placed(),
    revision: screen.model.revision,
    rendered,
    slot,
  });
};
/** Studio guesses the default export by itself, and knows no name for it. */
function showsNow() {
  const name = exportOf(file);
  return name === "default" ? undefined : name;
}
function placed(): Pick<Snapshot, "place" | "hasShell"> {
  const { path, route } = placeOf(file);
  return {
    place: { path, ...(route && { route }) },
    ...(hasShell() && { hasShell: true }),
  };
}
/** Takes over the changes of the page that no observer has told about yet. */
let changes: (() => void) | undefined;

let checking = 0;
/**
 * Looks for changes without a sign in what is left of a few frames, and measures again then. It
 * waits for the page to rest, because reading every look takes longer than a frame of a drag has.
 */
function check() {
  const mine = ++checking;
  checkAgain();
  const go = (deadline: IdleDeadline) => {
    if (mine !== checking || isLive()) return;
    // A little even if there is no time at all.
    const until = performance.now() + Math.max(3, deadline.timeRemaining() / 2);
    const changed = checkLooks(() => performance.now() > until);
    if (changed === undefined) return next();
    if (changed) touch();
  };
  // Safari has no requestIdleCallback.
  const next = () =>
    "requestIdleCallback" in window
      ? requestIdleCallback(go, { timeout: 100 })
      : setTimeout(() => go({ didTimeout: true, timeRemaining: () => 0 }), 50);
  setTimeout(() => mine === checking && next(), 150);
}
function report() {
  measuring = false;
  if (between || loading) return;
  // Not in every frame, because Studio has to draw what it hears.
  if (moves()) setTimeout(touch, 50);
  const next = snapshot();
  if (last && sameSnapshot(last, next)) return;
  post({ type: "snapshot", snapshot: pack(next) });
  boot?.step("report");
  check();
  if (openedNow().length) setTimeout(holdMenus, 300);
}
/** Measuring as many layers takes longer than a frame. */
const LARGE = 100;
/** What was drawn shows first, and its places are measured after that. */
function reportSoon() {
  let waits = true;
  const once = () => {
    if (!waits) return;
    waits = false;
    if (isLive()) touch();
    else report();
  };
  // A frame begins before the browser draws. A hidden page has none.
  requestAnimationFrame(() => setTimeout(once));
  setTimeout(once, 100);
}
/** Measures in the next frame, or soon if the page is hidden and has no frames. */
function touch() {
  if (isLive()) {
    disturbed = true;
    return rest();
  }
  if (measuring) return;
  measuring = true;
  const once = () => measuring && report();
  requestAnimationFrame(once);
  setTimeout(once, 100);
}

/** Notices when anything on the page may have moved or changed its size. */
function watch() {
  const { body } = document;
  const sizes = new ResizeObserver((entries) => {
    // Mostly it tells of what was just drawn and measured.
    if (!entries.every(isMeasured)) touch();
  });
  const observe = (root: Element) => {
    const watched = `[data-nox-node],[${ROOTS}]`;
    if (root.matches(watched)) sizes.observe(root);
    for (const node of root.querySelectorAll(watched)) sizes.observe(node);
  };
  const take = (records: MutationRecord[]) => {
    for (const { type, target, addedNodes, attributeName } of records) {
      if (attributeName === ROOTS && target instanceof Element)
        sizes.observe(target);
      forgetLook(type === "characterData" ? target.parentNode : target);
      // A theme or a font further up reaches everything inside.
      if (target === body) forgetLooks();
      for (const node of addedNodes) if (node instanceof Element) observe(node);
    }
  };
  const page = new MutationObserver((records) => {
    take(records);
    touch();
  });
  page.observe(body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  });
  changes = () => take(page.takeRecords());
  // Stylesheets come and go, and the theme is an attribute of the root element.
  new MutationObserver(() => {
    forgetTokens();
    forgetLooks();
    touch();
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "style", "data-ui-theme", "data-theme"],
  });
  /** Tailwind writes the CSS of a new class some time after the file has it. */
  const restyled = () => {
    forgetClasses();
    forgetRules();
    const isWaiting = (plan: Plan) => plan.commands.some((c) => c.of);
    if (!isLive() && state?.plans.some(isWaiting)) redraw();
  };
  addEventListener(
    "load",
    ({ target }) => target instanceof HTMLLinkElement && restyled(),
    true,
  );
  new MutationObserver((records) => {
    const own = (node: Node) =>
      node instanceof HTMLStyleElement && "noxOverlay" in node.dataset;
    const drawn = records.every(
      (r) =>
        own(r.target) ||
        (r.type === "childList" &&
          [...r.addedNodes, ...r.removedNodes].every(own)),
    );
    if (drawn) return;
    followTheme();
    restyled();
    forgetTokens();
    forgetLooks();
    touch();
  }).observe(document.head, {
    ...{ subtree: true, childList: true },
    // Turns a sheet on or off, which `showStyles` does for each screen.
    attributeFilter: ["media", "disabled"],
  });
  const events = ["run", "end", "cancel"].map((e) => "transition" + e);
  events.push("animationstart", "animationend", "animationcancel", "load");
  for (const name of events) document.addEventListener(name, touch, true);
  addEventListener("scroll", touch, true);
  addEventListener("resize", touch);
  void document.fonts.ready.then(touch);
  sizes.observe(body);
  observe(body);
  touch();
}

const heard = new Set<() => void>();
const themeNow = () =>
  !state ? "dark" : state.themed ? state.theme : themeForPage(state.theme);
let shownTheme: string | undefined;
/** The page of the app can look different now, and its components go with it. */
function followTheme() {
  if (!usesNox) return dressPage(state?.themed ? state.theme : undefined);
  if (themeNow() !== shownTheme) for (const notify of heard) notify();
}
const theme: ThemeStorage = {
  read: (): ThemePreference => (shownTheme = themeNow()),
  // Studio decides. An app that sets it does so until the next change in Studio.
  write: () => {},
  subscribe: (listener) => {
    heard.add(listener);
    return () => void heard.delete(listener);
  },
};

/** Reads what the use on the canvas gets, as long as it is there. */
function takeFrom({ key, from }: Alone) {
  if (!from || loading || from.revision !== screen.model.revision) return;
  const props = propsAt(container, from.id, from.instance);
  if (props) keepProps(key, props);
}

/** Names all that a screen may have kept from before. */
const situationOf = (state: FrameState | undefined) =>
  JSON.stringify([state?.situation, state?.address, !!state?.shell]);
let running: { situation: string; at?: string } | undefined;
/** How many screens had their routes. A place from before is that of another one. */
let opened = 0;
/** What starts anew if it changes: all of the screen, or only the page inside of the wrapper. */
function runningNow() {
  if (blank && running) return running;
  if (!keepsWrapper()) return (running = { situation: situationOf(state) });
  const { path } = placeOf(file);
  // Who is signed in and what a server says can depend on what comes after the path.
  const [query] = /[?#].*/s.exec(path) ?? [];
  return (running = {
    situation: JSON.stringify([state?.situation, query, !!state?.shell]),
    at: JSON.stringify([opened, alone?.key, path]),
  });
}

function applyProps({ component, file, props }: FrameState) {
  given = component
    ? {
        ...(unpack(component.sample) as object),
        ...(component.whole && examplesOf(file)),
        ...propsOf(component.key, componentExamplesOf(file, component.name)),
        ...props,
      }
    : props;
  giveProps(given);
}

function receive(message: ToFrame) {
  switch (message.type) {
    case "state": {
      const before = state;
      ({ state } = message);
      boot?.step("state");
      letGo();
      const { component } = state;
      const shownBefore = exportOf(file);
      givePlace({
        address: state.address,
        shell: state.shell,
        page: component?.place,
      });
      giveHandlers(state.handlers);
      const another =
        state.file !== file ||
        component?.key !== alone?.key ||
        // Its other component is at the other address.
        (!loading && exportOf(file) !== shownBefore);
      if (another && component) takeFrom(component);
      const changed =
        another ||
        situationOf(before) !== situationOf(state) ||
        JSON.stringify(before?.handlers) !== JSON.stringify(state.handlers) ||
        JSON.stringify(before?.props) !== JSON.stringify(state.props);
      alone = component;
      begin();
      if (another) void open(state.file);
      if (loading) return;
      if (changed) applyProps(state);
      if (before?.theme !== state.theme || before.themed !== state.themed)
        followTheme();
      if (changed) return show({ ...screen });
      redraw();
      return screen.model.layers.length < LARGE ? report() : reportSoon();
    }
    case "live":
      return follow(message.live);
    case "measure": {
      if (loading) return;
      settleScreen();
      // Other values are tried on top of a style sheet.
      if (isLive()) redraw();
      const trials = message.trials.map(tryOut);
      return post({
        type: "measured",
        key: message.key,
        snapshot: pack(snapshot()),
        trials,
      });
    }
    case "reload":
      return startOver();
    case "retry":
      if (loading) return;
      if (screen.outdated?.()) return void loadAgain();
      return show({ ...screen });
    case "capture": {
      const { key, width, node, classes = [], open = [] } = message;
      if (message.layout)
        return void Promise.all([import("./problems"), settle(width, moves)])
          .then(([{ problemsIn }]) => {
            settleScreen();
            const revision = screen?.model.revision ?? "";
            const layout = problemsIn(document, width);
            post({ type: "captured", key, revision, layout });
          })
          .catch(({ message: problem }: Error) =>
            post({ type: "captured", key, revision: "", problem }),
          );
      if (message.rules)
        return void refreshStyles(() => file).then(() => {
          settleScreen();
          const revision = screen?.model.revision ?? "";
          const without = unstyled(classes);
          const all = node ? document.querySelectorAll(selectorOf(node)) : [];
          const one = all[message.instance ?? 0] ?? all[0];
          const deciding = one && decidingOf(one);
          const said = { unstyled: without, deciding };
          post({ type: "captured", key, revision, ...said });
        });
      let revision = "";
      if (open.length) {
        shown = open;
        redraw();
      }
      // What Vite sent has to be there first, and what it brings changes the layout.
      const settled = refreshStyles(() => file).then(() =>
        settle(width, moves),
      );
      return void Promise.all([import("./capture"), settled])
        .then(async ([{ capture }]) => {
          // The page can have another version since it was asked.
          settleScreen();
          revision = screen?.model.revision ?? "";
          const drawn = capture(width, node);
          const without = unstyled(classes);
          post({ type: "copied", key });
          return { ...(await drawn), unstyled: without };
        })
        .then(
          (picture) => post({ type: "captured", key, revision, picture }),
          (e: Error) =>
            post({ type: "captured", key, revision, problem: e.message }),
        )
        .finally(() => {
          if (shown !== open) return;
          shown = [];
          redraw();
        });
    }
    case "scroll":
      return scrollBy({ top: message.by, behavior: "instant" });
  }
}
addEventListener("message", (e: MessageEvent<Envelope<ToFrame>>) => {
  if (e.source !== parent || !e.data?.nox) return;
  // The app has no use for these, and would have to tell them from its own.
  e.stopImmediatePropagation();
  receive(e.data.nox);
});

// A declaration, because the messages above can come first.
function show(next: RunningScreen) {
  screen = next;
  render();
}
/** Right before React renders the next version. */
function leave() {
  clearLive();
  undraw();
  forgetValues();
  between = true;
  rendered = false;
  const next = evaluatedModel();
  if (!next || !screen) return;
  const { layers, revision } = screen.model;
  const follow = (ids: readonly string[]) =>
    ids.flatMap((id) => followLayer(layers, next.layers, id) || []);
  const plan = planFor(next.revision);
  // A dialog that closed here for a moment would start its exit.
  keepOpen(plan?.opened ?? follow(openedNow()));
  // The same ID can mean another element there. Until the version has its name, that one would be
  // hidden or have the size of an empty container for whoever measures the page.
  outline(next.layers, plan?.hidden ?? follow(planFor(revision)?.hidden ?? []));
}

function Frame() {
  const root = useRef(container);
  const now = useSyncExternalStore(subscribe, () =>
    blank === "all" ? null : screen,
  );
  useLayoutEffect(() => {
    if (!now || blank) return;
    between = false;
    followTheme();
    redraw(true);
    report();
  }, [now]);
  if (!now) return null;
  const shown = (
    <ScreenBoundary
      edit={host}
      root={root}
      screen={now}
      props={given}
      {...runningNow()}
      empty={blank === "page"}
    />
  );
  return usesNox ? (
    // How much Nox draws is for the whole document. Without a provider only some components find that
    // out, and a screen would look different after another one than in a new document.
    <ThemeProvider storage={theme}>
      <UIProvider>{shown}</UIProvider>
    </ThemeProvider>
  ) : (
    shown
  );
}

forwardInput(() => state, post);
holdFocus(() => state);
holdDevices(() => state?.devices ?? []);
holdNavigation(post);
const started = new Promise<void>((resolve) => (begin = resolve));
post({ type: "ready" });
boot?.started();
const prepared = loadSetup(() => import("@studio-setup"));

let follower: Follower | undefined;
type Loader = { load(time: number, saved: string): Promise<ScreenModule> };
declare global {
  /** Called by the module that loads a screen, when its state cannot be kept. */
  var __noxReplaced: ((path: string, module: unknown) => void) | undefined;
}
globalThis.__noxReplaced = (path, module) => {
  if (path === file) follower?.replace(module);
};

const sheets = () =>
  screenNow(file).then(
    (now) => now.path === file && showStyles(now.styles),
    () => {},
  );
// An edit can bring back a style sheet that only the screen before had.
import.meta.hot?.on("vite:afterUpdate", ({ updates }) => {
  traces.runs(file);
  if (someHidden()) void sheets();
  if (updates.some((u) => /\.css(\?|$)/.test(u.path)))
    void refreshStyles(() => file);
});

let verifying = 0;
/**
 * Every version is announced before its update is sent. Nothing would tell the page afterwards that
 * the update did not arrive, and it would show the version before until the next edit.
 */
function verify() {
  const own = ++verifying;
  const path = file;
  const before = failures;
  const shown = () => {
    if (own !== verifying || path !== file || loading || unwanted()) return;
    if (!follower) return;
    if (!screen.outdated?.()) return { path, revision: screen.model.revision };
    // One that cannot be loaded is no reason to try again, and the last good one stays. If only the
    // version before it failed, this one never arrived.
    return failures === before ? { path, revision: "" } : undefined;
  };
  // Not for every version of a drag.
  setTimeout(() => {
    if (own === verifying) void keepFresh(shown, () => follower?.again());
  }, VERIFY_MS);
}
const VERIFY_MS = 500;
import.meta.hot?.on(VERSION_EVENT, ({ model }: SentVersion) => {
  if (model.file === file && !saved) verify();
});

const traces = new Traces();
/** Goes on in a new document, which starts with the screen that is open now. */
function startOver() {
  history.replaceState(null, "", addressFor(file));
  location.reload();
}

/** Loads a version again that could not be loaded, next to the one that is shown. */
async function loadAgain() {
  // Vite tells of it again only if the browser asks again.
  const { id } = refused || {};
  if (await follower?.retry()) return;
  // Nothing is lost if there was no version before it.
  if (!globalThis.__noxScreen) return startOver();
  if (!missed) return;
  // A browser does not ask for a file again that it did not get, unless in a new document. That one
  // has no version before, so the file has to be there now.
  const there = id
    ? `/@fs${id.startsWith("/") ? "" : "/"}${id}`
    : `/__nox/screen?path=${encodeURIComponent(file)}`;
  const answer = await fetch(there).catch(() => undefined);
  if (answer?.ok) startOver();
}

/** Runs a screen in this document, in place of the one before. */
async function open(path: string) {
  const own = {};
  latest = own;
  file = path;
  window.name = NAMED + path;
  globalThis.__noxOpen = path;
  loading = true;
  showAlone(alone?.name);
  follower?.pause();
  const [routes] = await Promise.all([routesOfScreen(path), prepared]);
  if (latest !== own) return;
  await loadParents(routes);
  if (latest !== own) return;
  giveRoutes(routes);
  opened++;
  traces.begin();
  const goesOn = await traces.goesOn(path);
  if (latest !== own) return;
  if (!goesOn && (await traces.ofModules())) return startOver();
  if (latest !== own) return;
  traces.runs(path);
  // What ran last is known by this, and nothing did if the new one throws while it loads.
  globalThis.__noxScreen = undefined;
  // A screen that throws while it loads must not keep the frame from following the file.
  let reason: unknown;
  const module = await import(
    /* @vite-ignore */ `/@id/${encodeURI(SCREEN_MODULE + path)}.js`
  )
    .then((loader: Loader) => loader.load(Date.now(), saved))
    .catch((e) => void (reason = e));
  await started;
  if (follower && latest === own) await sheets();
  if (latest !== own) return;
  // The first state can arrive before the setup module and its examples.
  if (state) applyProps(state);
  if (follower) {
    // Nothing of the one before may stay, also if the new one does not get as far as rendering.
    clearLive();
    undraw();
    forgetValues();
    keepOpen([]);
    blank = goesOn && keepsWrapper() ? "page" : "all";
    if (screen) screen = { ...screen };
    flushSync(render);
    blank = false;
    if (!goesOn && traces.onPage()) return startOver();
    scrollTo(0, 0);
    last = undefined;
    between = rendered = loading = false;
    follower.open(module, reason);
  } else {
    loading = false;
    follower = followScreen(host, module, show, leave, reason);
    createRoot(container).render(<Frame />);
    watch();
  }
  void connected().then(() => {
    if (latest === own) void refreshStyles(() => file);
  });
  if (module && !saved)
    void keepFresh(
      () =>
        latest === own ? { path, revision: screen.model.revision } : undefined,
      () => void open(path),
    );
}
let latest = {};
void open(file);
