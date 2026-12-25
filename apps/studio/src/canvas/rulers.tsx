import { memo, useEffect, useState } from "react";
import { useStudio } from "../state/store";
import { dom, frameStarts, useGeometry } from "./dom";
import { selectionRect } from "./view";

const SIZE = 20;
/** The smallest round step whose labels do not touch. */
const stepAt = (zoom: number) =>
  [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find(
    (step) => step * zoom >= 48,
  ) ?? 10000;

type Scale = {
  axis: "x" | "y";
  /** Where zero is, in screen pixels. */
  origin: number;
  zoom: number;
  length: number;
};
function Label({
  axis,
  at,
  value,
  mark,
}: {
  axis: "x" | "y";
  at: number;
  value: number;
  mark?: boolean;
}) {
  return axis === "x" ? (
    <text x={at + 3} y={9} data-mark={mark}>
      {value}
    </text>
  ) : (
    <text transform={`translate(9 ${at - 3}) rotate(-90)`} data-mark={mark}>
      {value}
    </text>
  );
}

const majorsIn = ({ origin, zoom, length }: Scale) => {
  const step = stepAt(zoom);
  const first = Math.ceil((SIZE - origin) / zoom / step);
  const last = Math.floor((length - origin) / zoom / step);
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => {
    const value = (first + i) * step;
    return { value, at: Math.round(origin + value * zoom) + 0.5 };
  });
};
/** Hundreds of lines, which only change with the view. */
const Ticks = memo(function Ticks({ axis, origin, zoom, length }: Scale) {
  const small = stepAt(zoom) / 5;
  const first = Math.ceil((SIZE - origin) / zoom / small);
  const last = Math.floor((length - origin) / zoom / small);
  let path = "";
  for (let n = first; n <= last; n++) {
    const at = Math.round(origin + n * small * zoom) + 0.5;
    const from = SIZE - (n % 5 === 0 ? 8 : 4);
    path += axis === "x" ? `M${at} ${from}V${SIZE}` : `M${from} ${at}H${SIZE}`;
  }
  return <path d={path} />;
});
/** `hidden` lists the values that something else is written over. */
const Labels = memo(function Labels({
  hidden,
  ...scale
}: Scale & { hidden: string }) {
  const without = hidden.split(" ").map(Number);
  return majorsIn(scale).map(({ value, at }) =>
    hidden && without.includes(value) ? null : (
      <Label key={value} axis={scale.axis} at={at} value={Math.round(value)} />
    ),
  );
});

function Ruler({
  mark,
  ...scale
}: Scale & { mark?: { from: number; to: number } }) {
  const { axis, origin, zoom, length } = scale;
  const x = axis === "x";
  const at = (value: number) => origin + value * zoom;
  // Labels under the marked ends would be unreadable.
  const hidden = mark
    ? majorsIn(scale)
        .filter((m) =>
          [mark.from, mark.to].some((v) => Math.abs(at(v) - m.at) < 30),
        )
        .map((m) => m.value)
        .join(" ")
    : "";
  const size = mark && (mark.to - mark.from) * zoom;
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
            ? { x: at(mark.from), width: size, height: SIZE }
            : { y: at(mark.from), height: size, width: SIZE })}
        />
      )}
      <Ticks {...scale} />
      <Labels {...scale} hidden={hidden} />
      {mark &&
        // One label is all that fits along a small selection.
        (size! < 34 ? [mark.from] : [mark.from, mark.to]).map((value, i) => (
          <Label
            key={i}
            axis={axis}
            at={at(value)}
            value={Math.round(value)}
            mark
          />
        ))}
    </svg>
  );
}

/** Rulers along the top and left edges, measured from the frame that is being edited. */
export const Rulers = memo(function Rulers() {
  useGeometry();
  useStudio((s) => s.selection);
  useStudio((s) => s.instance);
  useStudio((s) => s.model);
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
});
