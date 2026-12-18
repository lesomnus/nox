import { useLayoutEffect, useRef, type RefObject } from "react";

type Location = { href: string; state: unknown };

/** An optional adapter for apps that already manage browser history. */
export interface SlidingPagesHistory {
  readonly location: Location;
  push: (href: string, state: object) => void;
  go: (delta: number) => void;
  subscribe: (
    listener: (event: {
      location: Location;
      action?: { type: string };
    }) => void,
  ) => () => void;
  flush?: () => void;
}

function browserHistory(win: Window): SlidingPagesHistory {
  const location = () => ({
    href: win.location.href,
    state: win.history.state,
  });
  return {
    get location() {
      return location();
    },
    push: (href, state) => win.history.pushState(state, "", href),
    go: (delta) => win.history.go(delta),
    subscribe: (listener) => {
      const pop = () => listener({ location: location() });
      win.addEventListener("popstate", pop);
      return () => win.removeEventListener("popstate", pop);
    },
  };
}

type Entry = { owner: string; index: number };
type HistoryState = { __noxSlidingPages?: Entry };
type Session = { owner: string; href: string; trail: string[]; index: number };

export function useSlidingPagesHistory(
  root: RefObject<HTMLDivElement | null>,
  value: string,
  onValueChange: ((value: string) => void) | undefined,
  adapter: SlidingPagesHistory | undefined,
) {
  const latest = useRef({ value, onValueChange });
  const sync = useRef<() => void>(undefined);
  const enabled = onValueChange !== undefined;

  useLayoutEffect(() => {
    const viewport = root.current;
    const win = viewport?.ownerDocument.defaultView;
    if (!enabled || !win) return;

    const history = adapter ?? browserHistory(win);
    const dialog = viewport.closest("dialog");
    const active = () =>
      !dialog || (dialog.open && dialog.dataset.closing !== "true");
    let session: Session | undefined;
    let settling = false;
    let disposed = false;

    function position(location: Location) {
      const entry = (location.state as HistoryState | null)?.__noxSlidingPages;
      return entry &&
        location.href === session?.href &&
        entry.owner === session.owner
        ? entry.index
        : 0;
    }

    function traverse(delta: number) {
      settling = true;
      history.go(delta);
    }

    function restore() {
      if (settling) return;
      const index = position(history.location);
      if (index > 0) {
        // Return to the entry the caller was on when this sequence began.
        traverse(-index);
        return;
      }
      session = undefined;
      if (disposed) unsubscribe();
    }

    function update() {
      if (disposed || !active()) {
        restore();
        return;
      }
      if (settling) return;
      const { href, state } = history.location;
      const { value } = latest.current;
      if (session?.href !== href) {
        session = {
          owner: Math.random().toString(36),
          href,
          trail: [value],
          index: 0,
        };
      }
      const { index, trail, owner } = session;
      if (trail[index] === value) return;
      const previous = index > 0 ? trail.lastIndexOf(value, index - 1) : -1;
      if (previous >= 0) {
        traverse(previous - index);
        return;
      }
      session.trail = [...trail.slice(0, index + 1), value];
      session.index = index + 1;
      const hostState = typeof state === "object" ? state : undefined;
      history.push(href, {
        ...hostState,
        __noxSlidingPages: { owner, index: session.index },
      });
      history.flush?.();
    }

    const unsubscribe = history.subscribe(({ action, location }) => {
      if (action?.type === "PUSH" || action?.type === "REPLACE") return;
      const wasSettling = settling;
      settling = false;
      if (disposed || !active()) {
        restore();
        return;
      }
      if (location.href !== session?.href) {
        session = undefined;
        return;
      }
      session.index = position(location);
      if (wasSettling) {
        // A caller's Back button already changed its controlled value.
        update();
        return;
      }
      const next = session.trail[session.index];
      if (next !== undefined && next !== latest.current.value)
        latest.current.onValueChange?.(next);
    });

    const observer = dialog && new MutationObserver(update);
    if (dialog)
      observer?.observe(dialog, {
        attributes: true,
        attributeFilter: ["open", "data-closing"],
      });
    sync.current = update;

    return () => {
      disposed = true;
      observer?.disconnect();
      sync.current = undefined;
      restore();
    };
  }, [adapter, enabled, root]);

  useLayoutEffect(() => {
    latest.current = { value, onValueChange };
    sync.current?.();
  });
}
