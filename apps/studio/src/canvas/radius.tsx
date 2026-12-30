import { useRef } from "react";
import type { Layer } from "../../../../tooling/catalog";
import { appInfo } from "../state/app";
import { isUtility, plainStyle } from "../state/html";
import { corners, type Corner } from "../state/shorthand";
import {
  dragProps,
  getState,
  useStudio,
  withPending,
  type Value,
} from "../state/store";
import { holdRule, saveRule, type ClassRule } from "./class-rule";
import { radiiIn, showRadius, useRadiusRule, withRadius } from "./radius-rule";
import { utilityFor } from "../state/tailwind";
import { dom, rectOf, withinFrame } from "./dom";
import { dragging, noDrag } from "./edits";
import { put, setHint, useFollow } from "./follow";
import { startGesture } from "./gesture";
import type { FrameNode } from "./mirror";
import {
  clearPreview,
  cssOf,
  isToken,
  nearestToken,
  toPixels,
  tokensOf,
} from "./preview";

/*
 * The round handles inside the corners of the selection. One changes all corners, and with Alt
 * only its own. They follow the corner while it is dragged. What they change is saved where the
 * radius comes from: on the element, or in the rule of a class if the element says nothing.
 */
const PART = "radius";
/** Shorter sides on the screen leave no room between the handles. The guide names this number. */
export const ROOM = 24;
/** How far from the corner a handle is at least, so that it does not cover that for the size. */
const LEAST = 12;
/** The same for a small element, where the handles would otherwise lie on each other. */
const leastIn = (side: number) => Math.min(LEAST, Math.max(6.5, side / 4));
const SNAP = 1.5;

const names: Record<Corner, string> = {
  TopLeft: "top left",
  TopRight: "top right",
  BottomRight: "bottom right",
  BottomLeft: "bottom left",
};
const isLeft = (corner: Corner) => corner.endsWith("Left");
const isTop = (corner: Corner) => corner.startsWith("Top");
/** The radii during a drag, which the frame does not measure. */
let dragged: { id: string; radii: number[] } | undefined;

const fieldOf = (layer: Layer, name: string) =>
  layer.fields.find((f) => f.name === name);
const baseOf = (layer: Layer) =>
  fieldOf(layer, "radius") ?? fieldOf(layer, "borderRadius");
/** The property for one corner, if the element says it with one of its own. */
function ownCorner(layer: Layer, corner: Corner) {
  const name = `border${corner}Radius`;
  const field = fieldOf(layer, plainStyle(layer, name));
  const own = field && (isUtility(layer, field.name) || isSet(field));
  return own ? field : undefined;
}
const isSet = (field: { value?: unknown; locked?: string }) =>
  field.value !== undefined || field.locked !== undefined;

/** The radii on the screen in pixels, or undefined if a corner is an ellipse. */
function radiiOf(node: FrameNode) {
  const { width, height } = node.box;
  const most = Math.min(width, height) / 2;
  const radii = node.look.paint?.radius.map((css) => {
    if (/\s/.test(css)) return NaN;
    const size = parseFloat(css);
    return Math.min(most, css.endsWith("%") ? (size / 100) * width : size);
  });
  return radii?.every(Number.isFinite) ? radii : undefined;
}
/** A radius shows only on what has an edge. */
function hasEdge(node: FrameNode) {
  const { paint } = node.look;
  if (!paint) return false;
  const clear = /^(transparent|rgba\(\d+, \d+, \d+, 0\))$/;
  return (
    !clear.test(paint.background) ||
    (paint.borderStyle !== "none" && parseFloat(paint.borderWidth) > 0) ||
    paint.shadow !== "none"
  );
}

export function RadiusHandles({
  layer,
  node,
}: {
  layer: Layer;
  node: FrameNode;
}) {
  const view = useStudio((s) => s.view);
  const part = useStudio((s) =>
    s.drag?.kind === "value" ? s.drag.part : undefined,
  );
  const handles = useRef(new Map<Corner, HTMLButtonElement | null>());
  const base = baseOf(layer);
  const radii = radiiOf(node);
  const { width, height } = node.box;
  const says =
    isSet(base ?? {}) || corners.some((c) => isSet(ownCorner(layer, c) ?? {}));
  // It changes with the handles while they are dragged.
  const found = useRadiusRule(layer, node.look.paint?.radius);
  const rule = says ? undefined : found;
  const shown =
    base &&
    !base.locked &&
    // Until then nobody can tell where a change belongs.
    rule !== "unknown" &&
    radii &&
    (part === undefined || part === PART) &&
    Math.min(width, height) * view.zoom >= ROOM &&
    (isSet(base) || !!rule || hasEdge(node));
  useFollow(() => {
    const { x, y, width, height } = rectOf(node);
    const { zoom } = view;
    const now = dragged?.id === layer.id ? dragged.radii : radii;
    const seen = withinFrame({ x, y, width, height });
    corners.forEach((corner, i) => {
      const handle = handles.current.get(corner);
      if (!handle || !now) return;
      // The frame next to it is in the way of this corner.
      handle.hidden = isLeft(corner)
        ? seen.x > x
        : seen.x + seen.width < x + width;
      const most = (Math.min(width, height) * zoom) / 2;
      const inset = Math.min(
        // Beyond half the side they would change places, and on it they cover each other.
        most - (most < 2 * LEAST ? 5 : 0),
        Math.max(leastIn(2 * most), now[i] * zoom),
      );
      put(handle, {
        x:
          view.x +
          (isLeft(corner) ? x * zoom + inset : (x + width) * zoom - inset) -
          5,
        y:
          view.y +
          (isTop(corner) ? y * zoom + inset : (y + height) * zoom - inset) -
          5,
        width: 10,
        height: 10,
      });
    });
  }, [node]);
  if (!shown) return null;
  return corners.map((corner) => (
    <button
      key={corner}
      ref={(button) => void handles.current.set(corner, button)}
      type="button"
      tabIndex={-1}
      className="radius-handle"
      aria-label={`Radius ${names[corner]}`}
      title="Drag to round the corners. Hold Alt for this one only."
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        startRadius(e, layer, node, corner, rule);
      }}
    />
  ));
}

function startRadius(
  press: { clientX: number; clientY: number },
  given: Layer,
  node: FrameNode,
  corner: Corner,
  rule: ClassRule | undefined,
) {
  const layer = withPending(given);
  const base = baseOf(layer);
  const radii = radiiOf(node);
  if (!base || base.locked || !radii) return;
  const { zoom } = getState().view;
  const at = corners.indexOf(corner);
  const most = Math.floor(Math.min(node.box.width, node.box.height) / 2);
  const drag = dragProps(layer.id);
  const theme =
    !rule && isUtility(layer, base.name) ? appInfo().utilities : undefined;
  /** A variable of the theme means nothing in an app without Nox. */
  const tokens = rule
    ? tokensOf("radius").filter(
        (name) => dom.link?.mirror?.snapshot.tokens[cssOf(name, "radius")],
      )
    : base.tokens
      ? tokensOf("radius")
      : [];
  const steps = theme
    ? Object.entries(theme.radius).map(([name, px]) => ({ name, px }))
    : tokens.map((name) => ({ name, px: toPixels(name, "radius") }));
  const wasToken =
    !theme &&
    isToken(
      (rule ? radiiIn(rule.declared)[at] : base.value) as Value,
      "radius",
    );
  holdRule(rule);
  let changed: Record<string, Value | undefined> | undefined;
  // One radius for all replaces what single corners say.
  const own = corners.flatMap((c) => {
    const field = ownCorner(layer, c);
    return field && isSet(field) && !field.locked ? [field.name] : [];
  });
  startGesture(press, {
    cursor: "default",
    move: (event, dx, dy) => {
      const inward =
        ((isLeft(corner) ? dx : -dx) + (isTop(corner) ? dy : -dy)) / 2;
      // From where it is drawn, or the first pixels would do nothing.
      let px = Math.round(radii[at] + inward / zoom);
      px = Math.max(0, Math.min(most, px));
      const free = event.ctrlKey || event.metaKey;
      const near = free
        ? undefined
        : steps
            .filter((s) => s.px <= most && Math.abs(s.px - px) <= SNAP)
            .sort((a, b) => Math.abs(a.px - px) - Math.abs(b.px - px))[0];
      if (near) px = near.px;
      const named =
        !free && !theme && tokens.length > 0 && (wasToken || event.shiftKey);
      const value: Value = named ? nearestToken(px, "radius") : px;
      if (named) px = Math.min(most, toPixels(value, "radius"));
      const single = event.altKey;
      const ownField = ownCorner(layer, corner);
      dragged = {
        id: layer.id,
        radii: radii.map((r, i) => (!single || i === at ? px : r)),
      };
      dragging({ kind: "value", part: PART });
      const place = rule ? ` · .${rule.className}` : "";
      const label = named
        ? `${value} · ${px}`
        : near && theme
          ? `${px} · ${utilityFor("borderRadius", px, theme)}`
          : near && tokens.length
            ? `${px} · Shift for ${near.name}`
            : String(px);
      setHint({ label: label + place });
      if (rule) {
        changed = withRadius(
          rule,
          value as string | number,
          single ? corner : undefined,
        );
        return showRadius(layer.id, rule, changed);
      }
      drag.update(
        single
          ? { [ownField?.name ?? `${base.name}:${corner}`]: value }
          : {
              ...Object.fromEntries(
                own.map((name) => [name, undefined as unknown as Value]),
              ),
              [base.name]: value,
            },
      );
    },
    end: (moved) => {
      dragged = undefined;
      noDrag();
      if (rule && changed) void saveRule(rule, changed);
      else holdRule(undefined);
      if (!rule && moved) void drag.commit();
    },
    cancel: () => {
      if (rule) clearPreview();
      holdRule(undefined);
      drag.cancel();
      dragged = undefined;
      noDrag();
    },
  });
}
