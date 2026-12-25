import { useSyncExternalStore } from "react";
import { getState, type Rect } from "../state/store";

/** The canvas elements, shared by hit testing, overlays and view commands. */
export const dom = {
  viewport: null as HTMLDivElement | null,
  /** The origin of every position on the canvas. */
  world: null as HTMLDivElement | null,
  /** The screen in each frame. */
  arts: [] as (HTMLDivElement | null)[],
  /** The frame that is being edited. */
  get art(): HTMLDivElement | null {
    return this.arts[getState()?.frame ?? 0] ?? null;
  },
};
export const framesShown = () =>
  dom.arts.filter((art): art is HTMLDivElement => !!art?.isConnected);
/** Whether something belongs to the running screen rather than to Studio. */
export const inScreen = (node: unknown) =>
  node instanceof Element && framesShown().some((art) => art.contains(node));

export const nodesOf = (id: string, art = dom.art) =>
  id && art
    ? [...art.querySelectorAll<HTMLElement>(`[data-nox-node="${id}"]`)]
    : [];
export const nodeOf = (id: string, instance = 0): HTMLElement | undefined => {
  const nodes = nodesOf(id);
  return nodes[instance] ?? nodes[0];
};

let version = 0;
const listeners = new Set<() => void>();
export function touchGeometry() {
  version++;
  for (const notify of listeners) notify();
}
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};
/** Re-render when anything inside the screen may have moved or resized. */
export const useGeometry = () => useSyncExternalStore(subscribe, () => version);

export function watchGeometry(art: HTMLElement) {
  const sizes = new ResizeObserver(touchGeometry);
  const observe = () => {
    sizes.observe(art);
    art
      .querySelectorAll("[data-nox-node]")
      .forEach((node) => sizes.observe(node));
  };
  const changes = new MutationObserver((records) => {
    if (records.some((r) => r.type === "childList")) observe();
    touchGeometry();
  });
  changes.observe(art, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  });
  const events = ["scroll", "load", "transitionend", "animationend"];
  for (const name of events) art.addEventListener(name, touchGeometry, true);
  observe();
  touchGeometry();
  return () => {
    sizes.disconnect();
    changes.disconnect();
    for (const name of events)
      art.removeEventListener(name, touchGeometry, true);
  };
}

/** Scale and origin of the canvas as currently painted. */
function space() {
  const { art, world } = dom;
  if (!art || !world) return { x: 0, y: 0, zoom: 1 };
  const { x, y } = world.getBoundingClientRect();
  const { width } = art.getBoundingClientRect();
  return { x, y, zoom: width / art.offsetWidth || 1 };
}
/** The frame under a point, or the one that is being edited. */
export function artAt({
  clientX,
  clientY,
}: {
  clientX: number;
  clientY: number;
}) {
  return (
    framesShown().find((art) => {
      const r = art.getBoundingClientRect();
      return (
        r.left <= clientX &&
        clientX <= r.right &&
        r.top <= clientY &&
        clientY <= r.bottom
      );
    }) ?? dom.art
  );
}
/** Element bounds in unscaled CSS pixels from the first frame's top-left corner. */
export function rectOf(node: Element): Rect {
  const { x, y, zoom } = space();
  const r = node.getBoundingClientRect();
  return {
    x: (r.x - x) / zoom,
    y: (r.y - y) / zoom,
    width: r.width / zoom,
    height: r.height / zoom,
  };
}
export function pointIn(client: { clientX: number; clientY: number }) {
  const { x, y, zoom } = space();
  return { x: (client.clientX - x) / zoom, y: (client.clientY - y) / zoom };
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
 * Screen elements under a point, outermost first. The screen is inert while
 * designing, so this tests bounds instead of asking the browser.
 */
export function hitPath(
  client: { clientX: number; clientY: number },
  art = artAt(client),
) {
  if (!art) return [];
  const point = pointIn(client);
  let hit: HTMLElement | undefined;
  const reach = 3 / space().zoom;
  for (const node of art.querySelectorAll<HTMLElement>("[data-nox-node]")) {
    const r = rectOf(node);
    if (!r.width && !r.height) continue;
    const thin = Math.min(r.width, r.height) < 2 * reach;
    if (!inside(r, point, thin ? reach : 0)) continue;
    let clipped = false;
    for (let p = node.parentElement; p && p !== art; p = p.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(p);
      if (
        (overflowX !== "visible" || overflowY !== "visible") &&
        !inside(rectOf(p), point)
      )
        clipped = true;
    }
    // Later elements paint above earlier ones, and children above parents.
    if (!clipped) hit = node;
  }
  const path: HTMLElement[] = [];
  for (
    let node: HTMLElement | null | undefined = hit;
    node && art.contains(node);
    node = node.parentElement?.closest<HTMLElement>("[data-nox-node]")
  )
    path.unshift(node);
  return path;
}
export const identify = (node: HTMLElement) => {
  const id = node.dataset.noxNode!;
  const art = node.closest<HTMLDivElement>(".art");
  return { id, instance: Math.max(0, nodesOf(id, art).indexOf(node)) };
};
