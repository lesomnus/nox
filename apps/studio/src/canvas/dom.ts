import { useSyncExternalStore } from "react";
import { isHiddenLayer, isLockedLayer } from "../state/aside";
import { getState, type Rect } from "../state/store";
import { parentOf } from "../state/tree";
import { moved } from "./follow";
import type { FrameLink } from "./link";
import type { FrameNode } from "./mirror";

/** The canvas elements, shared by hit testing, overlays and view commands. */
export const dom = {
  viewport: null as HTMLDivElement | null,
  /** The origin of every position on the canvas. */
  world: null as HTMLDivElement | null,
  /** The box of each frame. */
  arts: [] as (HTMLDivElement | null)[],
  /** What each frame shows, as far as Studio knows. */
  links: [] as (FrameLink | null)[],
  /** A frame that nobody sees, for pictures at another width. See `spareAt`. */
  spare: null as FrameLink | null,
  /** The frame that is being edited. */
  get art(): HTMLDivElement | null {
    return this.arts[getState()?.frame ?? 0] ?? null;
  },
  get link(): FrameLink | null {
    return this.links[getState()?.frame ?? 0] ?? null;
  },
};
export const framesShown = () =>
  dom.arts.filter((art): art is HTMLDivElement => !!art?.isConnected);
/** Whether something belongs to the running screen rather than to Studio. */
export const inScreen = (node: unknown) =>
  node instanceof Element && framesShown().some((art) => art.contains(node));

export const FRAME_GAP = 80;
/** Where each frame starts on the canvas. */
export function frameStarts(frames: readonly number[]) {
  let x = 0;
  return frames.map((width) => {
    const start = x;
    x += width + FRAME_GAP;
    return start;
  });
}
export const frameStart = (frame: number) =>
  frameStarts(getState().frames)[frame] ?? 0;
/** The part of a place that is over its own frame, where another frame is next to it. */
export function withinFrame(at: Rect, frame = getState().frame): Rect {
  const { frames } = getState();
  if (frames.length < 2) return at;
  const start = frameStart(frame);
  const left = Math.max(at.x, start);
  const right = Math.min(at.x + at.width, start + frames[frame]);
  return { ...at, x: left, width: Math.max(0, right - left) };
}

const known = new WeakMap<object, Set<string>>();
/**
 * Whether an element is a layer that belongs to what is open. The inside of a component that a
 * screen uses is on the canvas like everything else, but only its instance is there to be edited.
 */
export function isOpen({ id }: FrameNode) {
  const { layers } = getState().model;
  let ids = known.get(layers);
  if (!ids) known.set(layers, (ids = new Set(layers.map((l) => l.id))));
  return !!id && ids.has(id);
}
/** An element or the closest one around it that is a layer of what is open. */
export function layerAt(node: FrameNode | undefined): FrameNode | undefined {
  for (let at = node?.layer(); at; at = at.parent?.layer())
    if (isOpen(at)) return at;
}

/** The elements of a layer, which is given by its ID in the version on the canvas. */
export function nodesOf(id: string, frame = getState().frame) {
  const mirror = dom.links[frame]?.mirror;
  // Another frame can be a moment behind, and then its IDs mean other layers.
  if (!id || mirror?.revision !== getState().model.revision) return [];
  // It is there without a place.
  if (isHiddenLayer(id)) return [];
  return mirror.copies(id);
}
export const nodeOf = (id: string, instance = 0): FrameNode | undefined => {
  const nodes = nodesOf(id);
  return nodes[instance] ?? nodes[0];
};

/**
 * Which copy of a layer belongs to the selected element: the one that shares the closest element
 * around it. In a list, that is the one of the same item.
 */
export function copyNear(id: string) {
  const { selected, instance } = getState();
  const around: FrameNode[] = [];
  for (let n = nodeOf(selected, instance); n; n = n.parent) around.push(n);
  let best = { index: 0, distance: Infinity };
  nodesOf(id).forEach((copy, index) => {
    for (let n: FrameNode | undefined = copy; n; n = n.parent) {
      const distance = around.indexOf(n);
      if (distance < 0) continue;
      if (distance < best.distance) best = { index, distance };
      break;
    }
  });
  return best.index;
}

/** The element that holds the children of a layer, which can be deep inside a component. */
export function holderIn(node: FrameNode): FrameNode {
  if (!node.instance) return node;
  const { layers } = getState().model;
  for (const inner of node.inside())
    if (inner.id && parentOf(layers, inner.id)?.id === node.id)
      return inner.parent!;
  return node;
}

let version = 0;
const listeners = new Set<() => void>();
export function touchGeometry() {
  version++;
  for (const notify of listeners) notify();
  moved();
}
/** Hears of every new measurement. */
export const onGeometry = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};
/** Re-render when anything inside the screen may have moved or resized. */
export const useGeometry = () =>
  useSyncExternalStore(onGeometry, () => version);
/** Re-render only when a certain measurement changes. `read` returns a number or a text. */
export const useMeasured = <T extends string | number | undefined>(
  read: () => T,
) => useSyncExternalStore(onGeometry, read);

/** Scale and origin of the canvas as currently painted. */
function space() {
  const { art, world } = dom;
  if (!art || !world) return { x: 0, y: 0, zoom: 1 };
  const { x, y } = world.getBoundingClientRect();
  const { width } = art.getBoundingClientRect();
  return { x, y, zoom: width / art.offsetWidth || 1 };
}
/** The frame under a point, or the one that is being edited. */
export function artAt(
  { clientX, clientY }: { clientX: number; clientY: number },
  otherwise = dom.art,
) {
  return (
    framesShown().find((art) => {
      const r = art.getBoundingClientRect();
      return (
        r.left <= clientX &&
        clientX <= r.right &&
        r.top <= clientY &&
        clientY <= r.bottom
      );
    }) ?? otherwise
  );
}
/** Element bounds in unscaled CSS pixels from the first frame's top-left corner. */
export const rectOf = ({
  frame,
  box,
}: Pick<FrameNode, "frame" | "box">): Rect => ({
  ...box,
  x: box.x + frameStart(frame),
});
export function pointIn(client: { clientX: number; clientY: number }) {
  const { x, y, zoom } = space();
  return { x: (client.clientX - x) / zoom, y: (client.clientY - y) / zoom };
}

/** Where an area of the canvas is in the window. */
export function toClient(r: Rect) {
  const { x, y, zoom } = space();
  const [left, top] = [x + r.x * zoom, y + r.y * zoom];
  return {
    left,
    top,
    right: left + r.width * zoom,
    bottom: top + r.height * zoom,
  };
}

/** What a rule of Nox compares with: the width inside padding and border. */
export function contentWidth({ box, look }: FrameNode) {
  const { border, padding } = look;
  return box.width - border.left - border.right - padding.left - padding.right;
}
export const right = (r: Rect) => r.x + r.width;
export const bottom = (r: Rect) => r.y + r.height;
export const contains = (outer: Rect, inner: Rect) =>
  outer.x <= inner.x + 0.5 &&
  outer.y <= inner.y + 0.5 &&
  right(outer) >= right(inner) - 0.5 &&
  bottom(outer) >= bottom(inner) - 0.5;
export const overlaps = (a: Rect, b: Rect) =>
  a.x < right(b) && b.x < right(a) && a.y < bottom(b) && b.y < bottom(a);
export function union(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    width: Math.max(...rects.map(right)) - x,
    height: Math.max(...rects.map(bottom)) - y,
  };
}
export const inside = (r: Rect, p: { x: number; y: number }, slack = 0) =>
  p.x >= r.x - slack &&
  p.x <= right(r) + slack &&
  p.y >= r.y - slack &&
  p.y <= bottom(r) + slack;

/**
 * Screen elements under a point, outermost first. The browser cannot be asked, since the frame
 * ignores the pointer while designing.
 */
export function hitPath(
  client: { clientX: number; clientY: number },
  art = artAt(client),
) {
  const mirror = art && dom.links[dom.arts.indexOf(art)]?.mirror;
  if (!mirror) return [];
  const point = pointIn(client);
  let hit: FrameNode | undefined;
  /** The thin elements that the pointer only just misses. */
  const near: { node: FrameNode; far: number }[] = [];
  const reach = 3 / space().zoom;
  for (const node of mirror.nodes) {
    if (!isOpen(node) || isLockedLayer(node.id!)) continue;
    const r = rectOf(node);
    if (!r.width && !r.height) continue;
    const thin = Math.min(r.width, r.height) < 2 * reach;
    if (!inside(r, point, thin ? reach : 0)) continue;
    // Later elements paint above earlier ones, and children above parents.
    if (!clipsOf(node).every((clip) => inside(clip, point))) continue;
    if (inside(r, point)) hit = node;
    else
      near.push({
        node,
        far: Math.hypot(
          Math.max(r.x - point.x, 0, point.x - r.x - r.width),
          Math.max(r.y - point.y, 0, point.y - r.y - r.height),
        ),
      });
  }
  // One of them never takes the place of what the pointer is on, only of what is around it. When
  // the canvas is zoomed out, everything is thin.
  const around = (node: FrameNode) => {
    for (let at = node.parent; at; at = at.parent) if (at === hit) return true;
    return !hit;
  };
  const closest = near
    .filter(({ node }) => around(node))
    .reduce<
      (typeof near)[number] | undefined
    >((best, next) => (best && best.far < next.far ? best : next), undefined);
  hit = closest?.node ?? hit;
  const path: FrameNode[] = [];
  for (let node = hit; node; node = layerAt(node.parent)) path.unshift(node);
  return path;
}
/** Areas outside of which an element is hidden. */
export function clipsOf(node: FrameNode) {
  const clips: Rect[] = [];
  // Nothing around a dialog clips it. Its place among the elements says nothing.
  for (let p = node; p.parent; p = p.parent) {
    if (p.look.position === "fixed") break;
    if (p.parent.parent && p.parent.look.clips) clips.push(rectOf(p.parent));
  }
  return clips;
}
export const identify = (node: FrameNode) => {
  const id = node.id!;
  const copies = dom.links[node.frame]?.mirror?.copies(id) ?? [];
  return { id, instance: Math.max(0, copies.indexOf(node)) };
};
