import { memo, useEffect, useState } from "react";
import { useStudio } from "../state/store";
import { dom } from "./dom";
import { frameStarts, selectionRect } from "./view";

const SIZE = 20;
/** A ruler has hundreds of lines, and most changes on the canvas do not move them. */
const alike = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);
/** The smallest round step whose labels do not touch. */
const stepAt = (zoom: number) =>
  [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find(
    (step) => step * zoom >= 48,
  ) ?? 10000;

const Ruler = memo(function Ruler({
  axis,
  origin,
  zoom,
  length,
  mark,
}: {
  axis: "x" | "y";
  /** Where zero is, in screen pixels. */
  origin: number;
  zoom: number;
  length: number;
  mark?: { from: number; to: number };
}) {
  const step = stepAt(zoom);
  const small = step / 5;
  const first = Math.ceil((SIZE - origin) / zoom / small);
  const last = Math.floor((length - origin) / zoom / small);
  const ticks = Array.from(
    { length: Math.max(0, last - first + 1) },
    (_, i) => first + i,
  );
  const x = axis === "x";
  const at = (value: number) => origin + value * zoom;
  const text = (value: number, position: number, strong: boolean) =>
    x ? (
      <text x={position + 3} y={9} data-mark={strong || undefined}>
        {value}
      </text>
    ) : (
      <text
        transform={`translate(9 ${position - 3}) rotate(-90)`}
        data-mark={strong || undefined}
      >
        {value}
      </text>
    );
  // Labels under the marked ends would be unreadable.
  const near = (position: number) =>
    mark && [mark.from, mark.to].some((v) => Math.abs(at(v) - position) < 30);
  return (
    <svg
      className="ruler"
      data-axis={axis}
      width={x ? length : SIZE}
      height={x ? SIZE : length}
    >
      <rect width="100%" height="100%" />
      {mark && (
        <rect
          className="ruler-mark"
          {...(x
            ? {
                x: at(mark.from),
                width: (mark.to - mark.from) * zoom,
                height: SIZE,
              }
            : {
                y: at(mark.from),
                height: (mark.to - mark.from) * zoom,
                width: SIZE,
              })}
        />
      )}
      {ticks.map((n) => {
        const value = n * small;
        const major = n % 5 === 0;
        const position = Math.round(at(value)) + 0.5;
        const from = SIZE - (major ? 8 : 4);
        return (
          <g key={n}>
            <path
              d={
                x
                  ? `M${position} ${from}V${SIZE}`
                  : `M${from} ${position}H${SIZE}`
              }
            />
            {major &&
              !near(position) &&
              text(Math.round(value), position, false)}
          </g>
        );
      })}
      {mark &&
        // One label is all that fits along a small selection.
        ((mark.to - mark.from) * zoom < 34
          ? [mark.from]
          : [mark.from, mark.to]
        ).map((value, i) => (
          <g key={i}>{text(Math.round(value), at(value), true)}</g>
        ))}
    </svg>
  );
}, alike);

/** Rulers along the top and left edges, measured from the frame that is being edited. */
export function Rulers() {
  const shown = useStudio((s) => s.rulers && s.mode === "design" && !s.bare);
  const { x, y, zoom } = useStudio((s) => s.view);
  const frames = useStudio((s) => s.frames);
  const frame = useStudio((s) => s.frame);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const { viewport } = dom;
    if (!viewport) return;
    const measure = () =>
      setSize({ width: viewport.clientWidth, height: viewport.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);
  if (!shown) return null;
  const start = frameStarts(frames)[frame] ?? 0;
  const box = selectionRect();
  return (
    <div className="rulers" aria-hidden="true">
      <Ruler
        axis="x"
        origin={x + start * zoom}
        zoom={zoom}
        length={size.width}
        mark={box && { from: box.x - start, to: box.x + box.width - start }}
      />
      <Ruler
        axis="y"
        origin={y}
        zoom={zoom}
        length={size.height}
        mark={box && { from: box.y, to: box.y + box.height }}
      />
      <i />
    </div>
  );
}
