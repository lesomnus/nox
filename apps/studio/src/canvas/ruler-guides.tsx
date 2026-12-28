import { useState } from "react";
import {
  guidesNow,
  setGuides,
  withGuide,
  type GuideAxis,
} from "../state/guides";
import { getState, useStudio } from "../state/store";
import { dom, frameStart, pointIn } from "./dom";
import { startGesture } from "./gesture";

type Press = { clientX: number; clientY: number };
/** One that is being dragged. Without `to` it is on its way out. */
type Moving = { axis: GuideAxis; from?: number; to?: number };

/** Where the pointer puts a line in the frame that is being edited, if it is not on the ruler. */
function placeOf(at: Press, axis: GuideAxis, ruler: number) {
  const box = dom.viewport!.getBoundingClientRect();
  const { clientX, clientY } = at;
  const inside =
    axis === "x"
      ? clientX > box.left + ruler && clientX < box.right
      : clientY > box.top + ruler && clientY < box.bottom;
  if (!inside) return;
  const { x, y } = pointIn(at);
  return Math.round(axis === "x" ? x - frameStart(getState().frame) : y);
}

/** What moves a line, and pulls a new one out of a ruler. `size` is how thick the rulers are. */
export function useGuideDrag(size: number) {
  const [moving, setMoving] = useState<Moving>();
  const start = (press: Press, axis: GuideAxis, from?: number) =>
    startGesture(
      { clientX: press.clientX, clientY: press.clientY },
      {
        cursor: axis === "x" ? "ew-resize" : "ns-resize",
        move: (e) => setMoving({ axis, from, to: placeOf(e, axis, size) }),
        end: (moved, e) => {
          setMoving(undefined);
          if (!moved) return;
          const to = placeOf(e, axis, size);
          if (to !== from) setGuides(withGuide(guidesNow(), axis, from, to));
        },
        cancel: () => setMoving(undefined),
      },
    );
  return { moving, start };
}

/** The lines that somebody pulled out of the rulers, with their positions. */
export function RulerGuides({
  origin,
  zoom,
  moving,
  start,
}: {
  /** Where the frame starts, in pixels of the canvas pane. */
  origin: { x: number; y: number };
  zoom: number;
} & ReturnType<typeof useGuideDrag>) {
  const guides = useStudio(guidesNow);
  const shown = (["x", "y"] as const).flatMap((axis) => [
    ...guides[axis]
      .filter((at) => !(moving?.axis === axis && moving.from === at))
      .map((at) => ({ axis, at, held: false })),
    ...(moving?.axis === axis && moving.to !== undefined
      ? [{ axis, at: moving.to, held: true }]
      : []),
  ]);
  return shown.map(({ axis, at, held }) => {
    const place = Math.round(origin[axis] + at * zoom);
    return (
      <div
        key={held ? "held" : `${axis} ${at}`}
        className="ruler-guide"
        data-axis={axis}
        data-at={at}
        data-held={held || undefined}
        title="Drag it back to the ruler to remove it."
        style={{
          transform:
            axis === "x" ? `translateX(${place}px)` : `translateY(${place}px)`,
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          start(e, axis, at);
        }}
      >
        <span>{at}</span>
      </div>
    );
  });
}
