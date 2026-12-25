import { useLayoutEffect, useMemo, useState, type RefObject } from "react";

/** The height of a row in pixels. `layers.css` has the same. */
export const ROW = 28;
/** Lists up to this length are rendered as a whole. */
const SMALL = 120;
/** Rows beyond both edges, so that scrolling does not show empty space. */
const MARGIN = 12;

/**
 * The places of the rows that have to exist: those near the visible part of the scroll area, and
 * those in `always`. The list starts at the top of the scroll area.
 */
export function useVisibleRows(
  viewport: RefObject<HTMLElement | null>,
  count: number,
  always: number[],
) {
  const [range, setRange] = useState({ first: 0, last: 60 });
  const large = count > SMALL;
  useLayoutEffect(() => {
    const { current: pane } = viewport;
    if (!large || !pane) return;
    const update = () => {
      // Whole steps, because most scroll events change nothing then.
      const step = (y: number) => Math.floor(y / ROW / 6) * 6;
      const first = step(pane.scrollTop) - MARGIN;
      const last = step(pane.scrollTop + pane.clientHeight) + 6 + MARGIN;
      setRange((before) =>
        before.first === first && before.last === last
          ? before
          : { first, last },
      );
    };
    update();
    const resized = new ResizeObserver(update);
    resized.observe(pane);
    pane.addEventListener("scroll", update, { passive: true });
    return () => {
      resized.disconnect();
      pane.removeEventListener("scroll", update);
    };
  }, [viewport, large]);
  const { first, last } = range;
  const kept = always.filter((i) => i >= 0 && i < count).join();
  return useMemo(() => {
    const [from, to] = large
      ? [Math.max(0, first), Math.min(count - 1, last)]
      : [0, count - 1];
    const places = new Set(kept ? kept.split(",").map(Number) : []);
    for (let i = from; i <= to; i++) places.add(i);
    return [...places].sort((a, b) => a - b);
  }, [large, count, first, last, kept]);
}

/** Stands for rows that do not exist now. */
export const Space = ({ rows }: { rows: number }) =>
  rows > 0 && <div role="presentation" style={{ height: rows * ROW }} />;
