import { useEffect, useLayoutEffect, useRef } from "react";
import type { Guide, Rect } from "../state/store";
import type { FrameNode } from "./mirror";

/*
 * What is drawn over the screen follows a drag without React. Whatever is placed on an element
 * says so with `useFollow`. During a drag the frame measures only these elements, and `moved` puts
 * everything in its place.
 */
const places = new Set<() => void>();
const watches = new Set<{ current: readonly (FrameNode | undefined)[] }>();

/** Something that is drawn over the screen may have another place. */
export function moved() {
  for (const place of places) place();
}

/** The elements of a frame that something is drawn on, by their places in the page. */
export function watched(frame: number) {
  const found = new Set<number>();
  for (const { current } of watches)
    for (const node of current)
      if (node?.frame === frame) found.add(node.index);
  return [...found];
}

/** Calls `place` after each render and whenever one of these elements moves. */
export function useFollow(
  place: () => void,
  nodes: readonly (FrameNode | undefined)[] = [],
) {
  const latest = useRef(place);
  const watch = useRef(nodes);
  useLayoutEffect(() => {
    latest.current = place;
    watch.current = nodes;
    place();
  });
  useEffect(() => {
    const follow = () => latest.current();
    places.add(follow);
    watches.add(watch);
    return () => {
      places.delete(follow);
      watches.delete(watch);
    };
  }, []);
}

/** What a drag of a value tells next to the pointer and on the canvas. */
export type Hint = {
  label: string;
  guides?: readonly Guide[];
  /** Areas elsewhere that have the same size now. */
  equal?: readonly Rect[];
};
const none: Hint = { label: "" };
let hint = none;
export const hintNow = () => hint;
/**
 * Sets the hint, which shows together with what the frame answers to `drawLive`. Anything drawn
 * before that would cost a frame of its own.
 */
export const setHint = (next: Hint) => void (hint = next);
export function clearHint() {
  if (hint === none) return;
  hint = none;
  moved();
}

/** Puts an element of the overlay somewhere, in pixels of the canvas pane. */
export function put(
  { style }: HTMLElement,
  {
    x,
    y,
    width,
    height,
  }: { x: number; y: number; width: number; height: number },
) {
  const set = (name: "transform" | "width" | "height", value: string) => {
    if (style[name] !== value) style[name] = value;
  };
  set("transform", `translate(${x}px, ${y}px)`);
  set("width", `${width}px`);
  set("height", `${height}px`);
}

/**
 * Writes a text without adding a node. New nodes make the browser match every `:has()` again, and
 * then the style of everything around.
 */
export function say(node: Element, text: string) {
  const { firstChild } = node;
  if (firstChild instanceof Text) {
    if (firstChild.data !== text) firstChild.data = text;
  } else node.append(text);
}
