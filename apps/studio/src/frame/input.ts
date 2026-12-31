import { isTextField, modifiers as held, reservedKey } from "./keys";
import { SCREEN_HOST, type FrameState, type FromFrame } from "./protocol";

type Navigation = EventTarget;
type NavigateEvent = Event & {
  navigationType: string;
  downloadRequest: string | null;
  destination: { url: string; sameDocument: boolean };
};

/** Whether something under the pointer can scroll in the wheel direction. */
function scrolls(target: EventTarget | null, dx: number, dy: number) {
  for (
    let node = target instanceof Element ? target : null;
    node;
    node = node.parentElement
  ) {
    const { overflowX, overflowY } = getComputedStyle(node);
    const free = (value: string) =>
      value === "auto" ||
      value === "scroll" ||
      node === document.documentElement;
    if (dy && free(overflowY) && node.scrollHeight > node.clientHeight)
      return true;
    if (dx && free(overflowX) && node.scrollWidth > node.clientWidth)
      return true;
  }
  return false;
}

/** Hands what the person does over the app to Studio, as far as Studio has a use for it. */
export function forwardInput(
  state: () => FrameState | undefined,
  post: (message: FromFrame) => void,
) {
  /** Studio follows this press until the release. */
  let pressed = false;
  /** The app does not hear of the press it follows. */
  let withheld = false;
  const keep = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const modifiers = (e: MouseEvent | KeyboardEvent) => ({
    altKey: e.altKey,
    ctrlKey: e.ctrlKey,
    metaKey: e.metaKey,
    shiftKey: e.shiftKey,
  });
  const point = (e: PointerEvent) =>
    post({
      type: "input",
      input: {
        ...modifiers(e),
        kind: e.type as "pointerdown",
        x: e.clientX,
        y: e.clientY,
        button: e.button,
        buttons: e.buttons,
        pointerId: e.pointerId,
        pointerType: e.pointerType,
      },
    });
  const on = <K extends keyof WindowEventMap>(
    name: K,
    listener: (e: WindowEventMap[K]) => void,
  ) =>
    window.addEventListener(name, listener, { capture: true, passive: false });

  on("pointerdown", (e) => {
    const now = state();
    // The word of Studio about the held keys can come after the click, which has them as well.
    if (now?.design && e.altKey && (e.ctrlKey || e.metaKey)) now.passing = true;
    const { design = true, passing = false } = now ?? {};
    // Without Ctrl/Cmd+Alt a press in Design is about the layers, also when a text field has the focus.
    withheld = e.button === 1 || (design && !(passing && e.altKey));
    pressed = design || e.button === 1;
    if (withheld) keep(e);
    if (pressed) point(e);
  });
  for (const name of ["mousedown", "mouseup", "click", "auxclick"] as const)
    on(name, (e) => {
      if (withheld) keep(e);
    });
  on("pointermove", (e) => {
    if (pressed || state()?.design) point(e);
    if (withheld && pressed) keep(e);
  });
  for (const name of ["pointerup", "pointercancel"] as const)
    on(name, (e) => {
      if (!pressed) return;
      pressed = false;
      point(e);
      if (withheld) keep(e);
    });
  on("dragstart", (e) => {
    // Links and images of the app would start a drag of their own.
    if (state()?.design) e.preventDefault();
  });
  on("wheel", (e) => {
    const zooming = e.ctrlKey || e.metaKey;
    if (!zooming && !state()?.design && scrolls(e.target, e.deltaX, e.deltaY))
      return;
    keep(e);
    post({
      type: "input",
      input: {
        ...modifiers(e),
        kind: "wheel",
        x: e.clientX,
        y: e.clientY,
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        deltaMode: e.deltaMode,
      },
    });
  });

  const key = (e: KeyboardEvent) => {
    const down = e.type === "keydown";
    const reserved = reservedKey(e);
    const modifier = held.includes(e.key);
    if (e.key === "Alt" ? state()?.design : reserved) keep(e);
    // Escape ends a drag that started over the app.
    else if (e.key === "Escape" && pressed) keep(e);
    else if (!modifier || !state()?.design) return;
    // What is held down when the app gets the focus is released there.
    if (!down && !modifier) return;
    post({
      type: "input",
      input: {
        ...modifiers(e),
        kind: down ? "keydown" : "keyup",
        key: e.key,
        code: e.code,
        repeat: e.repeat,
      },
    });
  };
  on("keydown", key);
  on("keyup", key);
  const focus = () =>
    post({
      type: "focus",
      held: document.hasFocus(),
      typing: document.hasFocus() && isTextField(document.activeElement),
    });
  window.addEventListener("focus", focus);
  on("focusin", focus);
  // The next element has the focus after the event.
  on("focusout", () => queueMicrotask(focus));
  window.addEventListener("blur", () => {
    focus();
    post({ type: "blur" });
  });
}

/** Keeps the document from being replaced, and tells where the app wanted to go. */
export function holdNavigation(post: (message: FromFrame) => void) {
  const report = (url: string, newTab = false) => {
    let shown = url;
    try {
      const { hostname, origin, href } = new URL(url);
      if (hostname === SCREEN_HOST) shown = href.slice(origin.length);
    } catch {
      // Not an address. Show it as it is.
    }
    post({ type: "navigate", url: shown.slice(0, 2000), newTab });
  };
  const { navigation } = window as { navigation?: Navigation };
  navigation?.addEventListener("navigate", (event) => {
    const e = event as NavigateEvent;
    if (e.destination.sameDocument || e.navigationType === "reload") return;
    if (e.downloadRequest != null || !e.cancelable) return;
    e.preventDefault();
    report(e.destination.url);
  });
  // Links to other windows, and every link in browsers without the Navigation API. The app comes
  // first, because its router may handle the link.
  window.addEventListener("click", (e) => {
    const link =
      e.target instanceof Element &&
      e.target.closest<HTMLAnchorElement | SVGAElement>("a");
    if (!link || e.defaultPrevented || link.hasAttribute("download")) return;
    const { href, target } =
      link instanceof HTMLAnchorElement
        ? link
        : { href: link.href.baseVal, target: link.target.baseVal };
    if (!href || href.startsWith("javascript:")) return;
    const url = new URL(href, document.baseURI);
    const away = !!target && target !== "_self";
    // With Alt, the other key is held to reach the app.
    const newTab =
      target === "_blank" ||
      (!e.altKey && (e.ctrlKey || e.metaKey)) ||
      e.shiftKey;
    const here = url.href.split("#")[0] === location.href.split("#")[0];
    // Alt lets clicks through while designing. The browser would download the link.
    if (e.altKey && here && url.hash) {
      e.preventDefault();
      location.hash = url.hash;
      return;
    }
    if (!away && !newTab && !e.altKey && (navigation || (here && url.hash)))
      return;
    e.preventDefault();
    report(url.href, newTab || away);
  });
  window.addEventListener("submit", (e) => {
    const form = e.target as HTMLFormElement;
    const target =
      e.submitter?.getAttribute("formtarget") ?? form.getAttribute("target");
    if (e.defaultPrevented || form.method === "dialog") return;
    const away = !!target && target !== "_self";
    if (navigation && !away) return;
    e.preventDefault();
    report(form.action, away);
  });
  window.open = (url) => {
    report(new URL(String(url ?? ""), document.baseURI).href, true);
    return null;
  };
}

/**
 * Leaves the keyboard with Studio while designing. A dialog that opens would take the focus, and
 * take it out of a field that is being edited.
 */
export function holdFocus(state: () => FrameState | undefined) {
  const held = () => {
    const { design = true, passing = false } = state() ?? {};
    return design && !passing;
  };
  const { focus } = HTMLElement.prototype;
  HTMLElement.prototype.focus = function (options) {
    if (!held()) focus.call(this, options);
  };
  /** Nothing inside an inert element can get the focus. */
  const without = (node: HTMLElement, show: () => void) => {
    const { inert } = node;
    if (held()) node.inert = true;
    try {
      show();
    } finally {
      node.inert = inert;
    }
  };
  const { showModal } = HTMLDialogElement.prototype;
  HTMLDialogElement.prototype.showModal = function () {
    without(this, () => showModal.call(this));
  };
  // A dialog of Nox fades out as a popover, and a dialog takes the focus also as that.
  const { showPopover } = HTMLElement.prototype;
  if (showPopover)
    HTMLElement.prototype.showPopover = function (...options) {
      without(this, () => showPopover.apply(this, options));
    };
  // The browser gives the focus back to what had it before the dialog, wherever it is now.
  const { close } = HTMLDialogElement.prototype;
  HTMLDialogElement.prototype.close = function (result) {
    const page = document.documentElement;
    const { inert } = page;
    if (held()) page.inert = true;
    try {
      close.call(this, result);
    } finally {
      page.inert = inert;
    }
  };
}
