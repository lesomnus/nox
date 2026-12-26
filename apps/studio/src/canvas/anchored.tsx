import { useEffect, useRef, type HTMLAttributes } from "react";
import { useStudio, type Rect } from "../state/store";
import { dom, useGeometry } from "./dom";
import { useFollow } from "./follow";
import type { FrameNode } from "./mirror";

/** Room for the size of the selection between it and the box. */
const GAP = 32;
/** The rulers are at the top and on the left. */
const EDGE = { top: 28, side: 28, end: 12 };

/**
 * A box of Studio next to something on the canvas: below it, or above it where that has no room.
 * It stays inside the pane, also when what it is about is scrolled away or gone.
 */
export function Anchored({
  area,
  on = [],
  gap = GAP,
  children,
  ...props
}: HTMLAttributes<HTMLElement> & {
  area: () => Rect | undefined;
  on?: readonly (FrameNode | undefined)[];
  gap?: number;
  [data: `data-${string}`]: unknown;
}) {
  useGeometry();
  const view = useStudio((s) => s.view);
  const box = useRef<HTMLElement>(null);
  /** Where it was, for the moment in which its element is replaced by a new one. */
  const last = useRef<Rect>(undefined);
  const above = useRef(false);
  const place = () => {
    const node = box.current;
    const pane = dom.viewport;
    if (!node || !pane) return;
    const rect = (last.current = area() ?? last.current);
    const { clientWidth: width, clientHeight: height } = pane;
    const own = { width: node.offsetWidth, height: node.offsetHeight };
    const { x, y, zoom } = view;
    const at = rect
      ? {
          left: x + rect.x * zoom,
          top: y + rect.y * zoom,
          bottom: y + (rect.y + rect.height) * zoom,
        }
      : { left: (width - own.width) / 2, top: 0, bottom: height / 3 };
    const most = height - EDGE.end - own.height;
    const below = at.bottom + gap;
    const over = at.top - gap - own.height;
    // It does not jump to the other side only because its text has got longer.
    const fits = { below: below <= most, above: over >= EDGE.top };
    if (above.current ? !fits.above : !fits.below)
      above.current = !fits.below && fits.above;
    const top = Math.max(
      EDGE.top,
      Math.min(above.current ? over : below, most),
    );
    const left = Math.max(
      EDGE.side,
      Math.min(at.left, width - EDGE.end - own.width),
    );
    const next = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    if (node.style.transform !== next) node.style.transform = next;
  };
  useFollow(place, on);
  const latest = useRef(place);
  latest.current = place;
  useEffect(() => {
    const sizes = new ResizeObserver(() => latest.current());
    if (box.current) sizes.observe(box.current);
    if (dom.viewport) sizes.observe(dom.viewport);
    return () => sizes.disconnect();
  }, []);
  return (
    <section ref={box} {...props}>
      {children}
    </section>
  );
}
