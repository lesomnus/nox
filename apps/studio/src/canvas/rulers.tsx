import { memo, useEffect, useRef, useState } from "react";
import { useStudio } from "../state/store";
import { dom, frameStarts, nodeOf, useGeometry } from "./dom";
import { say, useFollow } from "./follow";
import { RulerGuides, useGuideDrag } from "./ruler-guides";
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
/** Writes a label of a ruler next to a position. */
const placeOf = (axis: "x" | "y", at: number) =>
  axis === "x"
    ? `translate(${at + 3} 9)`
    : `translate(9 ${at - 3}) rotate(-90)`;
function place(text: SVGElement, axis: "x" | "y", at: number) {
  const now = placeOf(axis, at);
  if (text.getAttribute("transform") !== now)
    text.setAttribute("transform", now);
}
const Label = ({
  axis,
  at,
  value,
}: {
  axis: "x" | "y";
  at: number;
  value: number;
}) => (
  <text data-at={at} transform={placeOf(axis, at)}>
    {value}
  </text>
);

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
const Labels = memo(function Labels(scale: Scale) {
  return majorsIn(scale).map(({ value, at }) => (
    <Label key={value} axis={scale.axis} at={at} value={Math.round(value)} />
  ));
});

type Range = { from: number; to: number };
/** `mark` is what the ruler marks now. It moves with a drag, without React. */
function Ruler({
  mark,
  pull,
  ...scale
}: Scale & {
  mark: () => Range | undefined;
  pull: ReturnType<typeof useGuideDrag>["start"];
}) {
  const { axis, origin, zoom, length } = scale;
  const x = axis === "x";
  const root = useRef<SVGSVGElement>(null);
  useFollow(() => {
    const svg = root.current!;
    const now = mark();
    const at = (value: number) => origin + value * zoom;
    const area = svg.querySelector<SVGElement>(".ruler-mark")!;
    const size = now ? (now.to - now.from) * zoom : 0;
    area.style.display = now ? "" : "none";
    if (now) {
      area.setAttribute(axis, String(at(now.from)));
      area.setAttribute(x ? "width" : "height", String(size));
    }
    // One label is all that fits along a small selection.
    const ends = !now ? [] : size < 34 ? [now.from] : [now.from, now.to];
    svg
      .querySelectorAll<SVGTextElement>("text[data-mark]")
      .forEach((text, i) => {
        const value = ends[i];
        text.style.display = value === undefined ? "none" : "";
        if (value === undefined) return;
        const label = String(Math.round(value));
        say(text, label);
        place(text, axis, at(value));
      });
    // Labels under the marked ends would be unreadable.
    for (const text of svg.querySelectorAll<SVGTextElement>("text[data-at]")) {
      const own = Number(text.dataset.at);
      const under =
        !!now && [now.from, now.to].some((v) => Math.abs(at(v) - own) < 30);
      const display = under ? "none" : "";
      if (text.style.display !== display) text.style.display = display;
    }
  });
  return (
    <svg
      ref={root}
      className="ruler"
      data-axis={axis}
      width={x ? length : SIZE}
      height={x ? SIZE : length}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        // A line lies along the ruler that it comes from.
        pull(e, x ? "y" : "x");
      }}
    >
      <rect width="100%" height="100%" />
      <rect
        className="ruler-mark"
        {...(x ? { height: SIZE } : { width: SIZE })}
      />
      <Ticks {...scale} />
      <Labels {...scale} />
      <text data-mark />
      <text data-mark />
    </svg>
  );
}

/** Rulers along the top and left edges, measured from the frame that is being edited. */
export const Rulers = memo(function Rulers() {
  useGeometry();
  const selection = useStudio((s) => s.selection);
  const instance = useStudio((s) => s.instance);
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
  useFollow(
    () => {},
    shown
      ? selection.map((id) => nodeOf(id, selection.length > 1 ? 0 : instance))
      : [],
  );
  const { moving, start: pull } = useGuideDrag(SIZE);
  if (!shown) return null;
  const start = frameStarts(frames)[frame] ?? 0;
  return (
    <div className="rulers" aria-hidden="true">
      <RulerGuides
        origin={{ x: x + start * zoom, y }}
        zoom={zoom}
        moving={moving}
        start={pull}
      />
      <Ruler
        axis="x"
        origin={x + start * zoom}
        zoom={zoom}
        length={size.width}
        pull={pull}
        mark={() => {
          const box = selectionRect();
          return box && { from: box.x - start, to: box.x + box.width - start };
        }}
      />
      <Ruler
        axis="y"
        origin={y}
        zoom={zoom}
        length={size.height}
        pull={pull}
        mark={() => {
          const box = selectionRect();
          return box && { from: box.y, to: box.y + box.height };
        }}
      />
      <i />
    </div>
  );
});
