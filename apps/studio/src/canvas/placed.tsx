import { useRef, type HTMLAttributes } from "react";
import { useStudio, type Rect, type View } from "../state/store";
import { rectOf } from "./dom";
import { put, useFollow } from "./follow";
import type { FrameNode } from "./mirror";

/**
 * A box over an element of the screen, or over `area`. It follows a drag by itself, so nothing
 * around it has to be rendered. See `follow.ts`.
 */
export function Placed({
  on,
  area = () => (on ? rectOf(on) : undefined),
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  on?: FrameNode;
  area?: () => Rect | undefined;
  [data: `data-${string}`]: unknown;
}) {
  const view = useStudio((s) => s.view);
  const box = useRef<HTMLDivElement>(null);
  useFollow(() => {
    const at = area();
    if (at && box.current) put(box.current, onScreen(at, view));
  }, [on]);
  return <div ref={box} {...props} />;
}
export const onScreen = (r: Rect, { x, y, zoom }: View): Rect => ({
  x: x + r.x * zoom,
  y: y + r.y * zoom,
  width: r.width * zoom,
  height: r.height * zoom,
});
