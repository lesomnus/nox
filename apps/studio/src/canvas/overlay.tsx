import {
  memo,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type HTMLAttributes,
  type PointerEvent,
} from "react";
import type { Layer } from "../../../../tooling/catalog";
import { ChangeButton } from "../agent/change-card";
import { openAsk, useAssistant } from "../agent/state";
import { Work } from "../agent/work";
import { Glyph } from "../icons";
import { markKey, nodesOfMark, useMarked, useMarksShown } from "../state/marks";
import { colorOf, useOthers } from "../state/others";
import { takesAny } from "../palette/components";
import { titleOf } from "../state/component";
import { hiddenBy } from "./conditional";
import { fits, isInline } from "../state/nesting";
import {
  hover,
  current,
  dragShown,
  getState,
  isStill,
  labelOfItem,
  layerById,
  layersOf,
  nameOfLayer,
  openInsert,
  select,
  setFrame,
  setFrames,
  setPanel,
  useStudio,
  type Drag,
  type Guide,
  type Rect,
  type StudioState,
  type View,
} from "../state/store";
import {
  bottom,
  contains,
  dom,
  FRAME_GAP,
  frameStart,
  frameStarts,
  holderIn,
  nodeOf,
  nodesOf,
  overlaps,
  rectOf,
  right,
  useGeometry,
  useMeasured,
  withinFrame,
} from "./dom";
import {
  editable,
  fieldOf,
  isGapLocked,
  HOLD_MS,
  sizeName,
  itemsIn,
  slotAt,
  spacingOf,
  startResize,
  startSpacing,
  type Edge,
} from "./edits";
import type { Part } from "../state/spacing";
import type { ClassRule } from "./class-rule";
import { useSpacingRules } from "./spacing-rule";
import { hintNow, put, say, useFollow } from "./follow";
import { startGesture } from "./gesture";
import { TALLEST, type FrameNode } from "./mirror";
import {
  showProblem,
  useLayoutProblems,
  type LayoutProblem,
} from "./layout-problems";
import { useNear } from "./near";
import { pickAt } from "./pick";
import { lineOfGone } from "./gone";
import { Placed, onScreen } from "./placed";
import { mod } from "../state/actions";
import { scopeOf } from "../state/shared";
import { carriedSlot, straying } from "./preview";
import { isLockedLayer } from "../state/aside";
import { childrenOf, pathTo } from "../state/tree";
import { RadiusHandles } from "./radius";
import { Rulers } from "./rulers";
import {
  flowAxis,
  flowChildren,
  flowLine,
  flowLines,
  spacingRegions,
  type Axis,
} from "./spacing";
import { TextEditor } from "./text-editor";
import { isBeyond, selectionRect, shownPart } from "./view";

/** Overlays are laid out in screen pixels so strokes stay sharp at any zoom. */
function useScreenRect() {
  const { x, y, zoom } = useStudio((s) => s.view);
  return (r: Rect) => ({
    left: x + r.x * zoom,
    top: y + r.y * zoom,
    width: r.width * zoom,
    height: r.height * zoom,
  });
}
const round = (n: number) => Math.round(n * 10) / 10;

const edges: { name: string; edge: Edge }[] = [
  { name: "top", edge: { x: 0, y: -1 } },
  { name: "right", edge: { x: 1, y: 0 } },
  { name: "bottom", edge: { x: 0, y: 1 } },
  { name: "left", edge: { x: -1, y: 0 } },
  { name: "top left", edge: { x: -1, y: -1 } },
  { name: "top right", edge: { x: 1, y: -1 } },
  { name: "bottom right", edge: { x: 1, y: 1 } },
  { name: "bottom left", edge: { x: -1, y: 1 } },
];
const NO_BOX: Rect = { x: 0, y: 0, width: 0, height: 0 };
const HANDLE = 9;
/** Below this on the screen, a box that is zoomed out has no handles, or they would be all there is. */
const TINY = 8;
/** An element is small if one of its sides is shorter, in its own pixels or on the screen. */
const SMALL = 32;
/**
 * How thick handles are and how much of that is inside the selection. Those of a small one are
 * outside of it at every zoom, or a drag that starts near its edge would resize it. They cover no
 * more than a third of a neighbor of the same size, so that it can still be selected. Next to a
 * padding with a handle of its own, only the edge is about the size.
 */
function handleRoom(
  { width, height }: Rect,
  zoom: number,
  padded: { x: boolean; y: boolean },
) {
  const least = Math.min(width, height);
  const small = Math.min(least, least * zoom) < SMALL;
  const room = (length: number, padded: boolean) => {
    const shown = length * zoom;
    if (small)
      return {
        size: Math.max(3, Math.min(HANDLE, shown / 3)),
        inside: shown < 6 ? -3 : 0,
      };
    return padded
      ? { size: 6, inside: 1 }
      : { size: HANDLE, inside: HANDLE / 2 };
  };
  return {
    x: room(width, padded.x),
    y: room(height, padded.y),
    hidden: zoom < 1 && least * zoom < TINY,
  };
}

const Handles = memo(function Handles({
  id,
  width,
  height,
}: {
  id: string;
  /** Whether these can be changed. */
  width: boolean;
  height: boolean;
}) {
  return edges.map(({ name, edge }) => {
    // A corner is only useful when both dimensions can change.
    if ((edge.x && !width) || (edge.y && !height)) return null;
    return (
      <button
        key={name}
        type="button"
        tabIndex={-1}
        className="handle"
        data-corner={!!edge.x && !!edge.y}
        data-x={edge.x}
        data-y={edge.y}
        aria-label={`Resize ${name}`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          const layer = layerById(getState(), id);
          if (layer) startResize(e, layer, edge);
        }}
      />
    );
  });
});

function Spacing({ layer, node }: { layer: Layer; node: FrameNode }) {
  const part = useStudio((s) =>
    s.drag?.kind === "value" ? s.drag.part : undefined,
  );
  if (part === "size" || part === "offset") return null;
  return <Regions layer={layer} node={node} part={part} />;
}
/** With more gaps than this, only those next to the pointer exist. */
const MANY = 40;
function Regions({
  layer,
  node,
  part,
}: {
  layer: Layer;
  node: FrameNode;
  part?: string;
}) {
  const view = useStudio((s) => s.view);
  const { zoom } = view;
  const regions = useRef(new Map<string, HTMLButtonElement | null>());
  const { padding, gaps } = spacingRegions(node);
  const ruleOf = useSpacingRules(layer);
  /** Where a part comes from, if the element says nothing about it. */
  const from = (region: Part) => {
    const { spot, px } = spacingOf(layer, region, node);
    return spot.locked || spot.value !== undefined
      ? undefined
      : ruleOf(region, px);
  };
  const many = gaps.length > MANY;
  useFollow(() => {
    const { padding, gaps } = spacingRegions(node);
    const place = (
      key: string,
      name: string,
      size: number,
      rect: Rect,
      axis?: Axis,
    ) => {
      const button = regions.current.get(key);
      if (!button) return;
      const r = onScreen(rect, view);
      // Keep a closed gap grabbable without covering small neighbors.
      const grab = axis ? Math.max(0, 6 - size * zoom) / 2 : 0;
      put(
        button,
        axis === "y"
          ? { ...r, y: r.y - grab, height: r.height + 2 * grab }
          : { ...r, x: r.x - grab, width: r.width + 2 * grab },
      );
      const title = `${name} ${round(size)}`;
      if (button.title !== title) button.title = title;
      const closed = String(size < 1);
      if (axis && button.dataset.closed !== closed)
        button.dataset.closed = closed;
    };
    for (const { side, rect } of padding) {
      const size = side === "left" || side === "right" ? "width" : "height";
      place(side, "Padding", rect[size], rect);
    }
    gaps.forEach(({ axis, rect }, i) =>
      place(`${i}`, "Gap", axis === "x" ? rect.width : rect.height, rect, axis),
    );
  }, [node, ...node.children]);
  /** Those far from the window are left out while a gap of a long list is dragged. */
  const pane = many && part ? (dom.viewport?.clientHeight ?? 0) : 0;
  const seen = (rect: Rect) => {
    const { y, height } = onScreen(rect, view);
    return y + height > -pane / 4 && y < 1.25 * pane;
  };
  const keep = (key: string) => (button: HTMLButtonElement | null) =>
    void regions.current.set(key, button);
  const near = useNear(
    [...padding, ...gaps].map((r) => r.rect),
    16,
  );
  const { width, height } = node.box;
  // There would be nothing left to take hold of the element itself.
  if (Math.min(width, height) * zoom < 20 && !part) return null;
  const press =
    (region: Part, rule: ClassRule | undefined) =>
    (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const point = { clientX: e.clientX, clientY: e.clientY };
      startSpacing(
        point,
        layer,
        region,
        () => {
          const hit = pickAt(point);
          if (hit) select(hit.id, hit.instance);
        },
        rule,
      );
    };
  const ofGap = {
    x: gaps.some((g) => g.axis === "x") ? from({ gap: "x" }) : undefined,
    y: gaps.some((g) => g.axis === "y") ? from({ gap: "y" }) : undefined,
  };
  return (
    <>
      {editable(layer, "padding") &&
        padding.map(({ side, rect }, index) => {
          const { width, height } = onScreen(rect, view);
          if (Math.min(width, height) < 1 && part !== side) return null;
          const rule = from({ padding: side });
          // Until then nobody can tell where a change belongs.
          if (rule === "unknown") return null;
          return (
            <button
              key={side}
              ref={keep(side)}
              type="button"
              tabIndex={-1}
              className="spacing"
              data-kind="padding"
              data-near={near(index)}
              data-axis={side === "left" || side === "right" ? "x" : "y"}
              data-active={part === side}
              aria-label={`Padding ${side}`}
              onPointerDown={press({ padding: side }, rule)}
            />
          );
        })}
      {fieldOf(layer, "gap") &&
        gaps.map(({ axis, rect }, index) => {
          const rule = ofGap[axis];
          if (rule === "unknown") return null;
          if (many && !(part ? seen(rect) : near(padding.length + index)))
            return null;
          return (
            <button
              key={index}
              ref={keep(`${index}`)}
              type="button"
              tabIndex={-1}
              className="spacing"
              data-kind="gap"
              data-near={near(padding.length + index)}
              data-axis={axis}
              data-active={part === "gap"}
              data-locked={isGapLocked(layer, axis, node)}
              aria-label={`Gap ${index + 1}`}
              onPointerDown={press({ gap: axis }, rule)}
            />
          );
        })}
    </>
  );
}

/** The name of the hovered element. The size of the selection makes room where the two meet. */
function HoverName({ name }: { name: string }) {
  const tag = useRef<HTMLSpanElement>(null);
  // Both move with the canvas, so every render looks again.
  useLayoutEffect(() => {
    const badge = tag.current
      ?.closest(".overlay")
      ?.querySelector<HTMLElement>(".selection .size-badge");
    if (!badge) return;
    const a = tag.current!.getBoundingClientRect();
    const b = badge.getBoundingClientRect();
    badge.toggleAttribute(
      "data-covered",
      a.left < b.right &&
        b.left < a.right &&
        a.top < b.bottom &&
        b.top < a.bottom,
    );
    return () => badge.removeAttribute("data-covered");
  });
  return (
    <span ref={tag} className="name-tag">
      {name}
    </span>
  );
}
/** Distances from the selection to the hovered element, as in Figma. */
function Distances({ from, to }: { from: Rect; to: Rect }) {
  const place = useScreenRect();
  const lines: { axis: "x" | "y"; at: number; start: number; end: number }[] =
    [];
  const line = (axis: "x" | "y", at: number, start: number, end: number) => {
    if (end - start > 0.5) lines.push({ axis, at, start, end });
  };
  const cx = from.x + from.width / 2;
  const cy = from.y + from.height / 2;
  if (contains(to, from) || contains(from, to)) {
    const [outer, inner] = contains(to, from) ? [to, from] : [from, to];
    const x = inner.x + inner.width / 2;
    const y = inner.y + inner.height / 2;
    line("x", y, outer.x, inner.x);
    line("x", y, right(inner), right(outer));
    line("y", x, outer.y, inner.y);
    line("y", x, bottom(inner), bottom(outer));
  } else {
    if (to.x >= right(from)) line("x", cy, right(from), to.x);
    else if (right(to) <= from.x) line("x", cy, right(to), from.x);
    if (to.y >= bottom(from)) line("y", cx, bottom(from), to.y);
    else if (bottom(to) <= from.y) line("y", cx, bottom(to), from.y);
  }
  return (
    <>
      <div className="measured" style={place(to)} />
      {lines.map(({ axis, at, start, end }, index) => (
        <div
          key={index}
          className="distance"
          data-axis={axis}
          style={place(
            axis === "x"
              ? { x: start, y: at, width: end - start, height: 0 }
              : { x: at, y: start, width: 0, height: end - start },
          )}
        >
          <span>{Math.round(end - start)}</span>
        </div>
      ))}
    </>
  );
}

const guideRect = ({ axis, at, start, end }: Guide): Rect =>
  axis === "x"
    ? { x: at, y: start, width: 0, height: end - start }
    : { x: start, y: at, width: end - start, height: 0 };
/**
 * What the dragged thing lines up with, and other places of the same size. They come and go with
 * the pointer, so they are made here and not by React.
 */
function Guides() {
  const view = useStudio((s) => s.view);
  const layer = useRef<HTMLDivElement>(null);
  useFollow(() => {
    const { guides = [], equal = [] } = hintNow();
    const wanted: { className: string; rect: Rect; guide?: Guide }[] = [
      ...equal.map((rect) => ({ className: "equal", rect })),
      ...guides.map((guide) => ({
        className: "distance guide",
        rect: guideRect(guide),
        guide,
      })),
    ];
    const { children } = layer.current!;
    while (children.length > wanted.length)
      children[children.length - 1].remove();
    wanted.forEach(({ className, rect, guide }, i) => {
      let node = children[i] as HTMLElement | undefined;
      if (!node) layer.current!.append((node = document.createElement("div")));
      if (node.className !== className) node.className = className;
      put(node, onScreen(rect, view));
      const axis = guide && (guide.axis === "x" ? "y" : "x");
      if (node.dataset.axis !== axis)
        if (axis) node.dataset.axis = axis;
        else delete node.dataset.axis;
      const label = node.firstElementChild;
      if (!guide?.label) label?.remove();
      else if (label) say(label, guide.label);
      else {
        const next = document.createElement("span");
        next.textContent = guide.label;
        node.append(next);
      }
    });
  });
  return <div ref={layer} className="guides" />;
}

/** The size of the selection, or its position while that is dragged. */
function SizeBadge({
  size,
  side,
  hidden,
}: {
  size: () => Rect;
  side?: string;
  /** Why there is nothing to see, if that is so. */
  hidden?: () => string | undefined;
}) {
  const badge = useRef<HTMLSpanElement>(null);
  const offset = useStudio(
    (s) => s.drag?.kind === "value" && s.drag.part === "offset",
  );
  useFollow(() => {
    const node = badge.current;
    if (!node) return;
    const { label, guides } = hintNow();
    const box = size();
    const why = !box.width && !box.height ? hidden?.() : undefined;
    node.toggleAttribute("data-hidden", !!why);
    const text =
      offset && label
        ? label
        : why || `${Math.round(box.width)} × ${Math.round(box.height)}`;
    say(node, text);
    // The distances are on one side of the element, so the position goes to the other.
    const upright = offset
      ? guides?.find((g) => g.axis === "x" && g.label)
      : undefined;
    const place = !offset
      ? side
      : upright && upright.start >= bottom(box) - 1
        ? "above"
        : "below";
    if (place && node.dataset.side !== place) node.dataset.side = place;
  });
  return <span ref={badge} className="size-badge" />;
}

/** Buttons between the children of a container, and one inside a container without any. */
function InsertButtons({ layer }: { layer: Layer }) {
  const place = useScreenRect();
  const layers = useStudio(layersOf);
  const own = nodeOf(layer.id);
  const node = own && holderIn(own);
  const items = node ? itemsIn(layer, node) : [];
  const rects = items.map((c) => c.rect);
  const axis = node ? flowAxis(node) : "y";
  const lines =
    node && rects.length
      ? [...rects, undefined].map((_, i) => flowLine(node, rects, axis, i))
      : [];
  const { zoom } = useStudio((s) => s.view);
  // The dots are outside of the container, where the lines begin.
  const near = useNear(
    lines.map((r) =>
      axis === "x"
        ? { ...r, y: r.y - 24 / zoom, height: r.height + 24 / zoom }
        : { ...r, x: r.x - 24 / zoom, width: r.width + 24 / zoom },
    ),
    24,
  );
  if (!node || !takesAny(layers, layer)) return null;
  const box = rectOf(node);
  if (node.empty) {
    const { left, top, width, height } = place(box);
    return (
      <button
        type="button"
        className="insert-empty"
        aria-label={`Add to empty ${nameOfLayer(layer)}`}
        style={{ left: left + width / 2, top: top + height / 2 }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => openInsert({ parent: layer.id })}
      >
        + Add
      </button>
    );
  }
  // Between the rows of a grid or of wrapped children there is no single place for a line.
  if (!rects.length || flowLines(rects, axis).length > 1) return null;
  const outer = place(box);
  return lines.map((at, position) => {
    if (lines.length > MANY && !near(position)) return null;
    const line = place(at);
    const x = axis === "x";
    // Outside the container, where neither handles nor spacing are.
    const from = x ? outer.top - 13 : outer.left - 13;
    const length = x
      ? line.top + line.height - from
      : line.left + line.width - from;
    return (
      <button
        key={position}
        type="button"
        tabIndex={-1}
        className="insert-slot"
        data-near={near(position)}
        data-axis={axis}
        aria-label={`Insert into ${nameOfLayer(layer)} at position ${position + 1}`}
        title="Insert here"
        style={
          {
            ...(x
              ? { left: line.left, top: from }
              : { left: from, top: line.top }),
            "--length": `${length}px`,
          } as CSSProperties
        }
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() =>
          openInsert({
            parent: layer.id,
            index: slotAt(layer, items, position),
          })
        }
      >
        <span>+</span>
      </button>
    );
  });
}

const FrameChrome = memo(function FrameChrome({
  index,
  start,
}: {
  index: number;
  start: number;
}) {
  const { x: left, y, zoom } = useStudio((s) => s.view);
  const x = left + start * zoom;
  const width = useStudio((s) => s.frames[index]);
  const several = useStudio((s) => s.frames.length > 1);
  // Up to the next frame. A single one has all the space.
  const room = several ? (width + FRAME_GAP) * zoom - 8 : undefined;
  const active = useStudio((s) => s.frame === index);
  const name = useStudio((s) => titleOf(s.model.file, s.component));
  const none = useStudio((s) => !s.selected);
  const heightNow = () => dom.links[index]?.height.shown ?? 0;
  const height = useMeasured(heightNow);
  const size = useRef<HTMLSpanElement>(null);
  const edge = useRef<HTMLDivElement>(null);
  const sizeText = (height: number) =>
    // All of it or only the width, because a part of a number is a wrong number.
    !room || room >= 96 ? `${width} × ${height}` : `${width}`;
  useFollow(() => {
    const text = sizeText(heightNow());
    say(size.current!, text);
    const length = `${heightNow() * zoom}px`;
    if (edge.current!.style.height !== length)
      edge.current!.style.height = length;
  });
  const state = useStudio((s) => s.frameStates?.[index]);
  const title = state === undefined ? name : state || "As set up";
  // Frames with states have the same width.
  const which = !several
    ? ""
    : state === undefined
      ? ` at ${width}`
      : ` of ${title}`;
  const resize = (next: number) => {
    const width = Math.max(160, Math.min(2560, Math.round(next)));
    const { frames, frameStates } = getState();
    setFrames(
      frames.map((w, i) => (frameStates || i === index ? width : w)),
      index,
      frameStates,
    );
  };
  return (
    <>
      <div
        className="frame-title"
        data-active={several && active}
        style={{ left: x, top: y - 26, maxWidth: room }}
      >
        <button
          type="button"
          className="frame-label"
          aria-label={`${title} ${width} × ${height}, select frame`}
          aria-pressed={none && active}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            setFrame(index);
            select("");
          }}
        >
          {(!room || room >= 160) && (
            <span className="frame-name">{title}</span>
          )}
          <span ref={size} className="frame-size" />
        </button>
        {several && (
          <button
            type="button"
            className="frame-close"
            aria-label={`Close frame${which}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              const { frames, frame, frameStates } = getState();
              const next = frames.filter((_, i) => i !== index);
              setFrames(
                next,
                Math.min(frame - (index < frame ? 1 : 0), next.length - 1),
                frameStates?.filter((_, i) => i !== index),
              );
            }}
          >
            ×
          </button>
        )}
      </div>
      <div
        ref={edge}
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={`Resize frame${which}`}
        aria-valuemin={160}
        aria-valuemax={2560}
        aria-valuenow={width}
        className="frame-edge"
        style={{ left: x + width * zoom, top: y }}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (!step) return;
          e.preventDefault();
          e.stopPropagation();
          resize(width + step * (e.shiftKey ? 10 : 1));
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          startGesture(e, {
            cursor: "ew-resize",
            move: (_, dx) => resize(width + dx / zoom),
            end: () => {},
            cancel: () => resize(width),
          });
        }}
      />
    </>
  );
});

/** What the others in this file have selected. */
function Visitors() {
  const others = useOthers();
  return others.flatMap((other) => {
    const node = other.layer && nodeOf(other.layer);
    if (!node) return [];
    return (
      <Placed
        key={other.id}
        on={node}
        className="visitor"
        style={{ "--person": colorOf(other) } as CSSProperties}
      >
        <span className="name-tag">{other.label}</span>
      </Placed>
    );
  });
}

/** Where a drag leads until the app shows it, measured in what the app shows now. */
function placeLine(drag: Drag | undefined): Rect | undefined {
  if (drag?.kind !== "move" || !drag.place) return;
  const { parent, position, skip } = drag.place;
  const node = nodeOf(current(parent, drag.at));
  if (!node) return;
  const ids = skip.map((id) => current(id, drag.at));
  const layer = getState().model.layers.find((l) => l.id === node.id);
  const rects = (layer ? itemsIn(layer, node) : flowChildren(node))
    .filter((c) => !ids.includes(c.node?.id ?? ""))
    .map((c) => c.rect);
  return rects.length
    ? flowLine(node, rects, flowAxis(node), Math.min(position, rects.length))
    : undefined;
}

const axisOfLine = (line: Rect | undefined) => line && (line.width ? "y" : "x");
/** How much room the button of a change takes. */
const MARK = 18;
/** What the agent changed so far, each with a button for its code. */
function Marks() {
  const changes = useMarked();
  const view = useStudio((s) => s.view);
  if (!useMarksShown()) return null;
  // Corners meet where one element is in another without a padding. Each button has its own place.
  const taken: { x: number; y: number }[] = [];
  const placeFor = (rect: Rect) => {
    const { x, y, width } = onScreen(rect, view);
    for (let order = 0; ; order++) {
      const at = { x: x + width - order * MARK, y };
      if (
        taken.some(
          (t) => Math.abs(t.x - at.x) < MARK && Math.abs(t.y - at.y) < MARK,
        )
      )
        continue;
      taken.push(at);
      return order;
    }
  };
  return changes.flatMap((change) => {
    const gone = change.kind === "removed";
    const lineOf = (node: FrameNode) =>
      change.kind === "removed" ? lineOfGone(change, node) : undefined;
    return nodesOfMark(change)
      .flatMap((id) => nodesOf(id))
      .map((node, index) => (
        <Placed
          key={`${markKey(change)}-${index}`}
          on={node}
          area={() => lineOf(node) ?? rectOf(node)}
          className={gone ? "agent-gone" : "agent-mark"}
          data-axis={axisOfLine(lineOf(node))}
          data-mark={
            gone
              ? undefined
              : ["added", "wrapped"].includes(change.kind)
                ? "added"
                : "changed"
          }
        >
          {index === 0 && (
            <ChangeButton
              change={change}
              order={placeFor(lineOf(node) ?? rectOf(node))}
            />
          )}
        </Placed>
      ));
  });
}

/** Opens the request for the selection, where it covers nothing that could be selected. */
function AskButton({ id, box, zoom }: { id: string; box: Rect; zoom: number }) {
  const offered = useAssistant(
    (s) => !!s.status?.available && !s.external && !s.ask,
  );
  const changes = useMarked();
  const marked = useMarksShown();
  // The size is in the middle.
  if (!offered || box.width * zoom < 130) return null;
  const size = { width: 22 / zoom, height: 20 / zoom };
  const x = right(box) - size.width;
  const taken = around(id);
  const free = (y: number) =>
    !taken.some((r) => overlaps(r, { x, y, ...size }));
  const side = free(bottom(box) + 7 / zoom)
    ? "below"
    : free(box.y - 7 / zoom - size.height)
      ? "above"
      : undefined;
  if (!side) return null;
  // The buttons of changes are in the same corner.
  const marks =
    marked && side === "above"
      ? changes.filter((c) => nodesOfMark(c)[0] === id).length
      : 0;
  return (
    <button
      type="button"
      tabIndex={-1}
      className="ask-open"
      style={{ right: marks * MARK }}
      data-side={side}
      aria-label="Ask the assistant about this"
      title={`Ask the assistant about this (${mod}+K)`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={openAsk}
    >
      <Glyph name="agent" size={13} />
    </button>
  );
}

/** What is next to a layer and next to those around it. */
function around(id: string) {
  const layers = layersOf(getState());
  const path = pathTo(layers, id);
  // What surrounds the selection does not count. Its other children do.
  return path
    .slice(0, -1)
    .flatMap((l) => childrenOf(layers, l.id).filter((c) => !path.includes(c)))
    .flatMap((l) => nodesOf(l.id).map(rectOf));
}
/** Where the size fits without covering what is next to the selection. */
function badgeSide(id: string, box: Rect, zoom: number) {
  const rects = around(id);
  const size = { width: 80 / zoom, height: 18 / zoom };
  const x = box.x + (box.width - size.width) / 2;
  const free = (y: number) =>
    !rects.some((r) => overlaps(r, { x, y, ...size }));
  if (free(bottom(box) + 7 / zoom)) return "below";
  if (free(box.y - 7 / zoom - size.height)) return "above";
  return box.height > 3 * size.height ? "inside" : "below";
}

type LayoutMark = { node: FrameNode; all: LayoutProblem[] };
/** What does not fit or breaks, in the frame where it does. */
function LayoutMarks() {
  const problems = useLayoutProblems();
  const marks = new Map<string, LayoutMark>();
  for (const problem of problems) {
    const { frame, copies, layers } = problem;
    const nodes = nodesOf(layers[0], frame);
    for (const copy of copies) {
      const node = nodes[copy];
      if (!node) continue;
      const key = `${frame} ${layers[0]} ${copy}`;
      const mark = marks.get(key);
      if (mark) mark.all.push(problem);
      else marks.set(key, { node, all: [problem] });
    }
  }
  const frames = [...new Set([...marks.values()].map((m) => m.node.frame))];
  return (
    <>
      {[...marks].map(([key, { node }]) => (
        <Placed
          key={key}
          on={node}
          area={() => withinFrame(rectOf(node), node.frame)}
          className="layout-mark"
        />
      ))}
      {frames.map((frame) => (
        <LayoutNotes
          key={frame}
          frame={frame}
          marks={[...marks].filter(([, { node }]) => node.frame === frame)}
        />
      ))}
    </>
  );
}
/**
 * The buttons of these marks. They stand beside the frame, next to their layers, because around a
 * layer there are others whose text they would cover.
 */
function LayoutNotes({
  frame,
  marks,
}: {
  frame: number;
  marks: readonly (readonly [string, LayoutMark])[];
}) {
  const view = useStudio((s) => s.view);
  const buttons = useRef(new Map<string, HTMLElement>());
  useFollow(
    () => {
      const { x, y, zoom } = view;
      const left = x + frameStart(frame) * zoom - NOTE - 2;
      const places = marks
        .map(([key, { node }]) => ({ key, top: y + rectOf(node).y * zoom }))
        .sort((a, b) => a.top - b.top);
      let free = -Infinity;
      for (const { key, top } of places) {
        // Those of layers in one line, or in each other, stand below each other.
        const at = Math.max(top, free);
        free = at + NOTE + 1;
        const button = buttons.current.get(key);
        if (button) put(button, { x: left, y: at, width: NOTE, height: NOTE });
      }
    },
    marks.map(([, { node }]) => node),
  );
  return marks.map(([key, { node, all }]) => {
    const text = all.map((p) => p.message).join(" ");
    return (
      <button
        key={key}
        ref={(button) => {
          if (button) buttons.current.set(key, button);
          else buttons.current.delete(key);
        }}
        type="button"
        className="layout-note"
        aria-label={text}
        title={text}
        onPointerEnter={() => node.id && hover(node.id)}
        onPointerLeave={() => hover("")}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => {
          showProblem(all[0]);
          setPanel("bottom", { open: true, tab: "issues" });
        }}
      >
        <Glyph name="alert" size={12} />
      </button>
    );
  });
}
const NOTE = 16;

/** The same elements in the other frames. */
function Echoes() {
  const frame = useStudio((s) => s.frame);
  const selection = useStudio((s) => s.selection);
  const frames = useStudio((s) => s.frames);
  return frames.flatMap((_, i) => {
    if (i === frame) return [];
    return selection.flatMap((id) =>
      nodesOf(id, i).map((node, j) => (
        <Placed
          key={`${i} ${id} ${j}`}
          on={node}
          area={() => withinFrame(rectOf(node), i)}
          className="twin echo"
        />
      )),
    );
  });
}

export function Overlay({ alt }: { alt: boolean }) {
  useGeometry();
  const place = useScreenRect();
  const design = useStudio((s) => s.mode === "design");
  const selected = useStudio((s) => layerById(s, s.selected));
  const selection = useStudio((s) => s.selection);
  const instance = useStudio((s) => s.instance);
  const hovered = useStudio((s) => layerById(s, s.hovered));
  const drag = useStudio((s) => s.drag);
  const editing = useStudio((s) => s.editing);
  const locked = useStudio((s) => isStill(s) || isLockedLayer(s.selected));
  const frames = useStudio((s) => s.frames);
  useStudio((s) => s.frame);
  // New screens arrive with new elements.
  useStudio((s) => s.model);
  const zoom = useStudio((s) => s.view.zoom);
  const several = selection.length > 1;
  const copies = selected ? nodesOf(selected.id) : [];
  const node = copies[instance] ?? copies[0];
  const box = several ? selectionRect() : node && rectOf(node);
  // The frame ends before it, so an outline would be around nothing.
  const cut = box && !several && isBeyond(box);
  const over =
    hovered && !selection.includes(hovered.id) && !drag && !editing
      ? nodeOf(hovered.id)
      : undefined;
  const target =
    drag?.kind === "insert" || drag?.kind === "draw"
      ? drag.parent
      : drag?.kind === "move" && drag.parent
        ? current(drag.parent, drag.at)
        : undefined;
  const dragged =
    drag?.kind === "insert" || drag?.kind === "draw"
      ? labelOfItem(drag.name)
      : drag?.kind === "move"
        ? drag.name
        : undefined;
  const drawing = drag?.kind === "draw" ? drag : undefined;
  const reason =
    drag?.kind === "insert" || drag?.kind === "draw" ? drag.reason : undefined;
  const parent = useStudio((s) => (target ? layerById(s, target) : undefined));
  const container = target ? nodeOf(target) : undefined;
  const moving = drag?.kind === "move";
  // What the app shows is where the element will be, once it shows the last position.
  const arrived = useStudio(dragShown);
  const slot =
    moving && !straying() && (arrived || drag.instant)
      ? (carriedSlot() ?? box)
      : undefined;
  const line =
    drag?.kind === "insert" || drag?.kind === "draw"
      ? drag.line
      : slot
        ? undefined
        : placeLine(drag);
  const beside = moving ? drag.beside : undefined;
  const near =
    beside && nodeOf(current(beside.id, drag!.kind === "move" ? drag!.at : ""));
  const offset = drag?.kind === "value" && drag.part === "offset";
  const starts = frameStarts(frames);
  const plain = !alt && !drag && !editing;
  const spaced =
    selected && editable(selected, "padding") && node?.look.padding;
  const room = handleRoom(box ?? NO_BOX, zoom, {
    x: !!spaced && Math.max(spaced.left, spaced.right) > 0,
    y: !!spaced && Math.max(spaced.top, spaced.bottom) > 0,
  });
  return (
    <div className="overlay">
      {frames.map((_, index) => (
        <FrameChrome key={index} index={index} start={starts[index]} />
      ))}
      {design && (
        <>
          {!drag && <LayoutMarks />}
          <Marks />
          <Work />
          <Visitors />
          {frames.length > 1 && <Echoes />}
          {several && box && !moving && (
            <>
              {selection.map((id) => {
                const node = nodeOf(id);
                return (
                  node && (
                    <Placed
                      key={id}
                      on={node}
                      area={() => withinFrame(rectOf(node))}
                      className="member"
                    />
                  )
                );
              })}
              <Placed
                className="selection"
                data-group="true"
                area={() => {
                  const all = selectionRect();
                  return all && withinFrame(all);
                }}
              >
                {drag?.kind !== "marquee" && (
                  <SizeBadge size={() => selectionRect() ?? box} />
                )}
              </Placed>
            </>
          )}
          {selected && cut && (
            <Placed
              className="beyond"
              role="note"
              area={() => shownPart(node ? rectOf(node) : box)}
            >
              <span>
                {nameOfLayer(selected)} is below what Studio draws (
                {TALLEST.toLocaleString("en")} px)
              </span>
            </Placed>
          )}
          {selected &&
            node &&
            box &&
            !cut &&
            !several &&
            !moving &&
            editing?.id !== selected.id && (
              <>
                {copies
                  .filter((copy) => copy !== node)
                  .map((copy, index) => (
                    <Placed
                      key={index}
                      on={copy}
                      area={() => withinFrame(rectOf(copy))}
                      className="twin"
                    />
                  ))}
                {!alt && !locked && drag?.kind !== "insert" && (
                  <Spacing layer={selected} node={node} />
                )}
                <Placed
                  on={node}
                  // What is wider than its frame does not reach into the next one.
                  area={() => withinFrame(rectOf(node))}
                  className="selection"
                  data-layer={selected.name}
                  data-shared={!!scopeOf(selected) || undefined}
                  data-locked={selected.fields.some(
                    (f) => f.unlock && f.locked,
                  )}
                  style={
                    {
                      "--in-y": `${room.y.inside}px`,
                      // Below the distance to the side, which is next to the middle.
                      "--clear": `${offset ? Math.max(0, 22 - (box.height * zoom) / 2) : 0}px`,
                    } as CSSProperties
                  }
                >
                  {!(alt && over) && (
                    <SizeBadge
                      size={() => rectOf(node)}
                      hidden={() => hiddenBy(node)}
                      side={badgeSide(selected.id, box, zoom)}
                    />
                  )}
                  {plain && (
                    <AskButton
                      id={selected.id}
                      box={withinFrame(box)}
                      zoom={zoom}
                    />
                  )}
                </Placed>
                {!locked && !offset && (!room.hidden || drag) && (
                  // At the real edges, also where the outline ends with the frame.
                  <Placed
                    on={node}
                    className="handles"
                    style={
                      {
                        "--in-x": `${room.x.inside}px`,
                        "--in-y": `${room.y.inside}px`,
                        "--size-x": `${room.x.size}px`,
                        "--size-y": `${room.y.size}px`,
                      } as CSSProperties
                    }
                  >
                    <Handles
                      id={selected.id}
                      width={editable(selected, sizeName(selected, "width"))}
                      height={editable(selected, sizeName(selected, "height"))}
                    />
                  </Placed>
                )}
                {!locked && !offset && drag?.kind !== "insert" && (
                  <RadiusHandles layer={selected} node={node} />
                )}
                {plain && !locked && <InsertButtons layer={selected} />}
              </>
            )}
          {over && hovered && alt && box ? (
            <Distances from={box} to={rectOf(over)} />
          ) : (
            over &&
            hovered && (
              <div className="hover" style={place(withinFrame(rectOf(over)))}>
                <HoverName name={nameOfLayer(hovered)} />
              </div>
            )
          )}
          {container && (
            <div
              className="drop-target"
              data-refused={!!reason}
              style={place(rectOf(container))}
            >
              <span className="name-tag">
                {reason ??
                  `${drag?.kind === "move" && drag.copy ? "Copy " : ""}${dragged} → ${parent && nameOfLayer(parent)}`}
              </span>
            </div>
          )}
          {near && beside && (
            <div className="beside" style={place(rectOf(near))}>
              <span className="name-tag">
                {beside.text}
                {beside.since !== undefined && (
                  <i
                    // Starts over when the pointer moves on.
                    key={beside.since}
                    className="hold"
                    style={{ animationDuration: `${HOLD_MS}ms` }}
                  />
                )}
              </span>
            </div>
          )}
          {drawing && (
            <div className="drawn" style={place(drawing.rect)}>
              <span className="size-badge">
                {Math.round(drawing.rect.width)} ×{" "}
                {Math.round(drawing.rect.height)}
              </span>
            </div>
          )}
          {slot && (
            <Placed className="drop-slot" area={() => carriedSlot() ?? slot} />
          )}
          {line && (
            <div
              className="drop-line"
              data-axis={line.width ? "y" : "x"}
              style={place(line)}
            />
          )}
          <Guides />
          {drag?.kind === "marquee" && (
            <div className="marquee" style={place(drag.rect)} />
          )}
          {editing && <TextEditor key={editing.key} edit={editing} />}
        </>
      )}
      <Rulers />
    </div>
  );
}
