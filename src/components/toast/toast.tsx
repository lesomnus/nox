import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useUI } from "../../providers/ui-provider";
import { Alert } from "../alert/alert";
import { Button } from "../button/button";
import type { Tone } from "../tone/tone";
import styles from "./toast.module.css";

export type ToastOptions = {
  /** What happened. Warning and danger interrupt a screen reader, the others wait. */
  tone?: Tone;
  /** A few words above the message. */
  title?: ReactNode;
  /** A button about the message, such as to undo. Pressing it also closes the message. */
  action?: { label: string; onClick: () => void };
  /**
   * How long it stays, in milliseconds: 5000, or 10000 for danger and with an action. With
   * `Infinity` it stays until somebody closes it.
   */
  duration?: number;
  /** A message with the same id takes the place of the one before. */
  id?: string;
};

export type Toast = {
  /** Shows a message and gives back its id. */
  (message: ReactNode, options?: ToastOptions): string;
  /** Takes one message away, or all of them. */
  dismiss: (id?: string) => void;
};

export type ToastProviderProps = {
  children?: ReactNode;
  /**
   * The corner or the edge of the window. The ends follow the direction of the text. Auto is the
   * bottom end, and the top on a window up to 600px wide, where a page often has its actions and
   * the keyboard below.
   */
  placement?: "auto" | "bottom-end" | "bottom" | "top-end" | "top";
  /** How many there are at a time. A new one takes the place of the oldest. */
  limit?: number;
};

type Item = ToastOptions & {
  id: string;
  message: ReactNode;
  /** Another one for every call, so that the time starts anew. */
  turn: number;
  leaving?: boolean;
};

const ToastContext = createContext<Toast | null>(null);

/** Tells what happened in a corner of the window. Needs a ToastProvider around the app. */
export function useToast(): Toast {
  const toast = useContext(ToastContext);
  if (!toast) throw new Error("useToast needs a ToastProvider around it.");
  return toast;
}

/**
 * Only what is in a modal dialog can be pressed while it is open, whatever is drawn above it. So
 * the messages move into the dialog that is in front.
 */
function front(): HTMLElement {
  const modals = [
    ...document.querySelectorAll<HTMLElement>("dialog:modal"),
  ].filter((dialog) => !dialog.closest("[inert]"));
  return (
    modals.filter((dialog) => dialog.contains(document.activeElement)).at(-1) ??
    modals.at(-1) ??
    document.body
  );
}

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Shows the messages of `useToast`. Put it once around the app, inside of the UIProvider. */
export function ToastProvider({
  children,
  placement = "auto",
  limit = 4,
}: ToastProviderProps) {
  const [items, setItems] = useState<readonly Item[]>([]);
  const turn = useRef(0);
  const most = useRef(limit);
  useLayoutEffect(() => {
    most.current = Math.max(1, limit);
  });

  const toast = useMemo<Toast>(() => {
    const show = (message: ReactNode, options: ToastOptions = {}) => {
      const at = ++turn.current;
      const item = { ...options, id: options.id ?? `toast-${at}`, message };
      setItems((all) => {
        const next = { ...item, turn: at };
        if (all.some((other) => other.id === item.id))
          return all.map((other) => (other.id === item.id ? next : other));
        const staying = all.filter((other) => !other.leaving);
        const extra = staying.length + 1 - most.current;
        // What went wrong stays the longest.
        const gone = [
          ...staying.filter((other) => other.tone !== "danger"),
          ...staying.filter((other) => other.tone === "danger"),
        ].slice(0, Math.max(0, extra));
        return [...all.filter((other) => !gone.includes(other)), next];
      });
      return item.id;
    };
    return Object.assign(show, {
      dismiss: (id?: string) =>
        setItems((all) =>
          all.map((item) =>
            id === undefined || item.id === id
              ? { ...item, leaving: true }
              : item,
          ),
        ),
    });
  }, []);
  const remove = useCallback(
    (item: Item) =>
      setItems((all) => all.filter((other) => other.turn !== item.turn)),
    [],
  );

  return (
    <ToastContext.Provider value={toast}>
      {children}
      {items.length > 0 && (
        <Corner
          items={items}
          placement={placement}
          dismiss={toast.dismiss}
          remove={remove}
        />
      )}
    </ToastContext.Provider>
  );
}

function Corner({
  items,
  placement,
  dismiss,
  remove,
}: {
  items: readonly Item[];
  placement: string;
  dismiss: (id: string) => void;
  remove: (item: Item) => void;
}) {
  const { t } = useUI();
  const [host] = useState(() => {
    const node = document.createElement("div");
    node.setAttribute("popover", "manual");
    node.className = styles.host;
    return node;
  });
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(() => document.hidden);
  const before = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const target = front();
      if (host.parentElement !== target) {
        const focused = host.contains(document.activeElement)
          ? (document.activeElement as HTMLElement)
          : null;
        target.append(host);
        // A dialog on its way out makes all that is in it inert, see `leaveModal`.
        host.inert = false;
        focused?.focus({ preventScroll: true });
      }
      // A popover is in front of everything that was opened before it, and is not cut off.
      if (host.isConnected && !host.matches(":popover-open"))
        host.showPopover?.();
    };
    place();
    const observer = new MutationObserver(place);
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributeFilter: ["open", "inert"],
    });
    // A screen reader says what comes into a region that it knows already.
    const timer = setTimeout(() => setReady(true), 50);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      host.remove();
    };
  }, [host]);

  useEffect(() => {
    const change = () => setPaused(document.hidden);
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);
  // Whoever closes a message with the keyboard goes on where they were.
  const giveBack = useCallback(() => {
    const target = before.current;
    before.current = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }, []);

  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  return createPortal(
    <section
      className={styles.corner}
      data-placement={placement}
      aria-label={t("Notifications")}
      aria-live="polite"
      aria-relevant="additions"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={(event) => {
        setFocused(true);
        const from = event.relatedTarget;
        if (from instanceof HTMLElement && !host.contains(from))
          before.current = from;
      }}
      onBlur={(event) => {
        if (host.contains(event.relatedTarget)) return;
        setFocused(false);
        before.current = null;
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Not the dialog that the messages are in.
        event.preventDefault();
        event.stopPropagation();
        const id = (event.target as HTMLElement).closest<HTMLElement>(
          "[data-toast-id]",
        )?.dataset.toastId;
        if (id) dismiss(id);
      }}
    >
      {ready &&
        items.map((item) => (
          <Message
            key={item.id}
            item={item}
            paused={paused || hovered || focused}
            dismiss={dismiss}
            remove={(gone) => {
              const node = document.activeElement;
              const held =
                node instanceof HTMLElement &&
                node.closest<HTMLElement>("[data-toast-id]")?.dataset
                  .toastId === gone.id;
              remove(gone);
              if (held) {
                setFocused(false);
                giveBack();
              }
            }}
          />
        ))}
    </section>,
    host,
  );
}

function Message({
  item,
  paused,
  dismiss,
  remove,
}: {
  item: Item;
  paused: boolean;
  dismiss: (id: string) => void;
  remove: (item: Item) => void;
}) {
  const { id, tone = "neutral", action, leaving, turn } = item;
  const node = useRef<HTMLDivElement>(null);
  const duration =
    item.duration ?? (tone === "danger" || action ? 10_000 : 5000);
  const left = useRef({ turn, duration, ms: duration });
  const latest = useRef(remove);
  useLayoutEffect(() => {
    latest.current = remove;
  });

  useEffect(() => {
    if (left.current.turn !== turn || left.current.duration !== duration)
      left.current = { turn, duration, ms: duration };
    const time = left.current;
    if (paused || leaving || !Number.isFinite(duration)) return;
    const from = performance.now();
    const timer = setTimeout(() => dismiss(id), Math.max(0, time.ms));
    return () => {
      clearTimeout(timer);
      time.ms -= performance.now() - from;
    };
  }, [paused, leaving, duration, turn, id, dismiss]);

  // Not an animation of the style sheet, which would start again in another dialog.
  useLayoutEffect(() => {
    if (reduced() || !node.current) return;
    // It comes from the edge that it is at.
    const { flexDirection } = getComputedStyle(node.current.parentElement!);
    const from = flexDirection === "column-reverse" ? -8 : 8;
    node.current.animate(
      [{ opacity: 0, transform: `translateY(${from}px) scale(0.98)` }, {}],
      { duration: 200, easing: "cubic-bezier(0.22, 0.61, 0.36, 1)" },
    );
  }, []);
  useLayoutEffect(() => {
    if (!leaving) return;
    const gone = () => latest.current(item);
    if (reduced() || !node.current) return gone();
    const animation = node.current.animate(
      [{}, { opacity: 0, transform: "scale(0.98)" }],
      { duration: 120, easing: "ease-in", fill: "forwards" },
    );
    const timer = setTimeout(gone, 120);
    return () => {
      clearTimeout(timer);
      animation.cancel();
    };
  }, [leaving, item]);

  return (
    <Alert
      ref={node}
      className={styles.toast}
      tone={tone}
      title={item.title}
      data-toast={tone}
      data-toast-id={id}
      onDismiss={() => dismiss(id)}
      actions={
        action && (
          <Button
            size="compact"
            variant="outline"
            onClick={() => {
              dismiss(id);
              action.onClick();
            }}
          >
            {action.label}
          </Button>
        )
      }
    >
      {item.message}
    </Alert>
  );
}
