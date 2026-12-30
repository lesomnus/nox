import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";

/** Overrides that apply while the element's content box is narrower than width. */
export type Below<T> = { width: number } & Partial<T>;
export type BelowRules<T> = Below<T> | readonly Below<T>[];

// The used width without padding or borders. Unlike getBoundingClientRect it is
// unaffected by transforms such as an editor canvas zoom.
function contentWidth(element: HTMLElement) {
  const css = getComputedStyle(element);
  const width = parseFloat(css.width);
  if (css.boxSizing !== "border-box") return width;
  return (
    width -
    parseFloat(css.paddingLeft) -
    parseFloat(css.paddingRight) -
    parseFloat(css.borderLeftWidth) -
    parseFloat(css.borderRightWidth)
  );
}

/**
 * Responsive props driven by the element's own width. A container query cannot
 * express this without another element, because a container never matches its
 * own query and size containment would stop it from hugging its content.
 *
 * The width is read before the first paint and changes are committed inside the
 * resize notification, so the previous arrangement is never painted. Only props
 * change: children keep their state, values and focus.
 */
export function useBelow<T extends object>(
  below: BelowRules<T> | undefined,
  element: RefObject<HTMLElement | null>,
): Partial<T> {
  const list = (
    Array.isArray(below) ? below : below ? [below] : []
  ) as readonly Below<T>[];
  const rules = [...list].sort((a, b) => b.width - a.width);
  const [matched, setMatched] = useState(0);
  const widths = rules.map((rule) => rule.width).join();
  useLayoutEffect(() => {
    const node = element.current;
    if (!widths || !node) return;
    const limits = widths.split(",").map(Number);
    // NaN, the width of a hidden element, matches nothing.
    const count = (width: number) =>
      limits.filter((limit) => width < limit).length;
    let current = count(contentWidth(node));
    setMatched(current);
    if (typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const observer = new ResizeObserver(([entry]) => {
      // display: none reports zero and would needlessly rearrange the children.
      if (!node.getClientRects().length) return;
      const next = count(entry.contentRect.width);
      if (next === current) return;
      current = next;
      // Changing columns also changes the observed height. Resume in the next
      // frame so the browser does not report an undelivered notification.
      observer.disconnect();
      flushSync(() => setMatched(next));
      frame = requestAnimationFrame(() => observer.observe(node));
    });
    observer.observe(node);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [widths, element]);
  const result: Partial<T> = {};
  for (const rule of rules.slice(0, matched)) {
    const { width, ...props } = rule;
    for (const [name, value] of Object.entries(props))
      if (value !== undefined) Object.assign(result, { [name]: value });
  }
  return result;
}

/** Keep a local ref while forwarding the caller's ref and its cleanup. */
export function useMergedRef<T>(forwarded: Ref<T> | undefined) {
  const local = useRef<T | null>(null);
  const attach = useCallback(
    (node: T | null) => {
      local.current = node;
      if (typeof forwarded === "function") {
        const cleanup = forwarded(node);
        if (typeof cleanup === "function")
          return () => {
            local.current = null;
            cleanup();
          };
      } else if (forwarded) forwarded.current = node;
    },
    [forwarded],
  );
  return [local, attach] as const;
}
