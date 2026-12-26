import { useEffect, useState } from "react";
import type { Rect } from "../state/store";
import { dom, pointIn } from "./dom";
import { gestureActive } from "./gesture";

type Point = { x: number; y: number };
/** How far a point is from an area. Nothing inside it. */
export const distance = (r: Rect, p: Point) =>
  Math.hypot(
    Math.max(r.x - p.x, 0, p.x - r.x - r.width),
    Math.max(r.y - p.y, 0, p.y - r.y - r.height),
  );

/**
 * The few areas next to the pointer, by their places in the list. Controls that belong to a long
 * list of children show up only there. `reach` is in screen pixels.
 */
export function useNear(rects: readonly Rect[], reach: number, most = 2) {
  const [near, setNear] = useState("");
  const key = JSON.stringify(rects);
  useEffect(() => {
    let last: PointerEvent | undefined;
    const find = () => {
      const { viewport } = dom;
      if (!last || !viewport?.contains(last.target as Node)) return setNear("");
      const point = pointIn(last);
      const box = dom.art?.getBoundingClientRect();
      const zoom = (box?.width ?? 0) / (dom.art?.offsetWidth ?? 1) || 1;
      const found = rects
        .map((r, i) => ({ i, far: distance(r, point) * zoom }))
        .filter(({ far }) => far <= reach)
        .sort((a, b) => a.far - b.far)
        .slice(0, most);
      setNear(found.map(({ i }) => i).join());
    };
    const move = (e: PointerEvent) => {
      last = e;
      if (!gestureActive()) find();
    };
    window.addEventListener("pointermove", move, true);
    return () => window.removeEventListener("pointermove", move, true);
  }, [key, reach, most]);
  return (index: number) => near.split(",").includes(String(index));
}
