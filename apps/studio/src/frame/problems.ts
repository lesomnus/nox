// What a page can tell about its layout without a picture. The page can be the one in the frame or a
// copy of it that is laid out elsewhere.

import type { ProblemPlace } from "./protocol";

export const LAYER = "[data-nox-node],[data-nox-root]";
const NAMES_MAX = 20;

type Found = Map<string, { elements: Element[]; word?: string }>;
/** Adds the layer that an element is or is in. */
function add(found: Found, element: Element, word?: string) {
  const layer = element.closest(LAYER);
  const id =
    layer?.getAttribute("data-nox-node") ??
    layer?.getAttribute("data-nox-root")?.split(" ")[0];
  if (!id) return;
  const known = found.get(id);
  if (known) known.elements.push(layer!);
  else found.set(id, { elements: [layer!], word });
}

/**
 * The layers that go on past the right edge of the page, where nobody sees them: the outermost
 * ones, and those with a text that does. What an element inside the page clips or scrolls is not
 * meant, nor what waits beside the page to be moved in.
 */
function pastRight(page: Document, width: number, within?: Element | null) {
  const view = page.defaultView!;
  const found: Found = new Map();
  const range = page.createRange();
  const isPast = ({ left, right, width: own }: DOMRect, end: number) =>
    own > 1 && Math.min(right, end) > width + 1 && left < end;
  const note = (element: Element) => void add(found, element);
  const clipOf = (element: Element) =>
    view.getComputedStyle(element).overflowX === "visible"
      ? Infinity
      : element.getBoundingClientRect().right;
  const visit = (element: Element, clip: number) => {
    const style = view.getComputedStyle(element);
    if (style.display === "none") return;
    const { position } = style;
    const box = element.getBoundingClientRect();
    // A dialog is not clipped by what is around it.
    let end = position === "fixed" ? Infinity : clip;
    if (style.visibility === "visible" && isPast(box, end)) {
      const isBeside = position === "fixed" || position === "absolute";
      if (isBeside && box.left >= width) return;
      // A place to grab, such as that of a scrollbar, can be larger than what is seen of it.
      if (!isBeside || draws(style, element)) return note(element);
    }
    end = Math.min(end, clipOf(element));
    for (const child of element.childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE) visit(child as Element, end);
      else if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
        range.selectNodeContents(child);
        if (
          style.visibility === "visible" &&
          isPast(range.getBoundingClientRect(), end)
        )
          note(element);
      }
    }
  };
  const body = page.querySelector("body")!;
  let clip = Infinity;
  for (let e = within?.parentElement; e && body.contains(e) && e !== body; )
    [clip, e] = [Math.min(clip, clipOf(e)), e.parentElement];
  if (within) visit(within, clip);
  else for (const child of body.children) visit(child, clip);
  return found;
}

/** Whether the last line of what a range has ends below a place, by more than its letters do. */
function endsBelow(range: Range, bottom: number) {
  const last = [...range.getClientRects()]
    .filter(({ width }) => width > 1)
    .sort((a, b) => a.bottom - b.bottom)
    .at(-1);
  return !!last && last.bottom > bottom + Math.max(1, last.height / 2);
}
/**
 * The layers with a text or a control that goes on past the bottom of a page that nobody can
 * scroll. What an element inside the page clips or scrolls is not meant, nor what waits below.
 */
function pastBottom(page: Document, within: Element) {
  const view = page.defaultView!;
  const found: Found = new Map();
  const range = page.createRange();
  const { innerHeight } = view;
  const clips = (style: CSSStyleDeclaration) =>
    ["hidden", "clip"].includes(style.overflowY);
  /** Whether an element is the page itself, as the outer one of an app often is. */
  const isPage = (element: Element, box: DOMRect) =>
    element === page.body ||
    (box.top < 1 && Math.abs(box.bottom - innerHeight) < 1);
  const root = [page.documentElement, page.body].filter(Boolean);
  const held = root.some((e) => clips(view.getComputedStyle(e)));
  const visit = (element: Element, end: number) => {
    const style = view.getComputedStyle(element);
    if (style.display === "none" || element.closest("svg")) return;
    const box = element.getBoundingClientRect();
    const isBeside = ["fixed", "absolute"].includes(style.position);
    if (isBeside && box.top >= innerHeight) return;
    if (style.transform !== "none" || style.translate !== "none") return;
    if (style.overflowY !== "visible" && !root.includes(element as HTMLElement))
      if (clips(style) && isPage(element, box)) end = Math.min(end, box.bottom);
      else return;
    const isSeen = style.visibility === "visible" && end < Infinity;
    if (isSeen && element.matches("button,input,select,textarea"))
      return void (
        box.width > 1 &&
        box.bottom > end + Math.max(1, box.height / 4) &&
        add(found, element)
      );
    for (const child of element.childNodes) {
      if (child.nodeType === 1 /* Node.ELEMENT_NODE */)
        visit(child as Element, end);
      else if (isSeen && child.nodeType === 3 && child.textContent?.trim()) {
        range.selectNodeContents(child);
        if (endsBelow(range, end)) add(found, element);
      }
    }
  };
  let end = held ? innerHeight : Infinity;
  for (
    let e = within.parentElement;
    e && !root.includes(e);
    e = e.parentElement
  )
    if (view.getComputedStyle(e).overflowY !== "visible") {
      const box = e.getBoundingClientRect();
      if (!clips(view.getComputedStyle(e)) || !isPage(e, box)) return found;
      end = Math.min(end, box.bottom);
    }
  visit(within, end);
  return found;
}

/** Scripts that go on in the next line anywhere have no words that could break. */
const words =
  /(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}])[\p{L}\p{N}\p{M}])+/gu;

/** The layers with a word that goes on in the next line, which looks like a mistake. */
function brokenWords(page: Document, within: Element) {
  const view = page.defaultView!;
  const found: Found = new Map();
  const range = page.createRange();
  const lines = () => {
    const tops: number[] = [];
    for (const { top, width, height } of range.getClientRects())
      if (width > 0 && !tops.some((t) => Math.abs(t - top) < height / 2))
        tops.push(top);
    return tops.length;
  };
  const texts = page.createTreeWalker(within, 4 /* NodeFilter.SHOW_TEXT */);
  for (let text = texts.nextNode(); text; text = texts.nextNode()) {
    const element = text.parentElement;
    const { data } = text as Text;
    if (!element || !data.trim() || data.includes("\u00ad")) continue;
    range.selectNodeContents(text);
    if (lines() < 2) continue;
    const { visibility, hyphens, writingMode } = view.getComputedStyle(element);
    if (visibility !== "visible" || hyphens === "auto") continue;
    if (!writingMode.startsWith("horizontal")) continue;
    for (const { index, 0: word } of data.matchAll(words)) {
      if (word.length < 2) continue;
      range.setStart(text, index);
      range.setEnd(text, index + word.length);
      if (lines() < 2) continue;
      add(found, element, word);
      break;
    }
  }
  return found;
}

/**
 * The layers that are larger than the room in the layer around them, and those with a text that is
 * larger than they are. What was put there on purpose, clips or scrolls is not meant.
 */
function pastParent(page: Document, within: Element) {
  const view = page.defaultView!;
  const found: Found = new Map();
  const range = page.createRange();
  const isOut = (inner: DOMRect, outer: DOMRect) =>
    inner.width > 1 &&
    inner.height > 1 &&
    (inner.right > outer.right + 1 ||
      inner.left < outer.left - 1 ||
      inner.bottom > outer.bottom + 1 ||
      inner.top < outer.top - 1);
  const isMoved = (style: CSSStyleDeclaration) =>
    ["absolute", "fixed", "sticky"].includes(style.position) ||
    style.transform !== "none" ||
    style.translate !== "none" ||
    (style.position === "relative" &&
      [style.top, style.left].some((v) => v !== "auto" && v !== "0px")) ||
    [
      style.marginTop,
      style.marginRight,
      style.marginBottom,
      style.marginLeft,
    ].some((margin) => margin.startsWith("-"));
  const isOpen = ({ overflowX, overflowY }: CSSStyleDeclaration) =>
    overflowX === "visible" && overflowY === "visible";
  const hasBox = ({ display }: CSSStyleDeclaration) =>
    display !== "contents" && display !== "inline" && display !== "none";
  /** Whether it sticks out of the closest layer around it that has a box of its own. */
  const sticksOut = (element: Element) => {
    const own = view.getComputedStyle(element);
    if (!hasBox(own) || own.visibility !== "visible" || isMoved(own))
      return false;
    let around = element.parentElement;
    for (; around && around !== page.body; around = around.parentElement) {
      const style = view.getComputedStyle(around);
      if (!isOpen(style)) return false;
      if (around.matches(LAYER) && hasBox(style))
        return isOut(
          element.getBoundingClientRect(),
          around.getBoundingClientRect(),
        );
      if (isMoved(style)) return false;
    }
    return false;
  };
  const isTooLong = (element: Element) => {
    const style = view.getComputedStyle(element);
    if (!hasBox(style) || !isOpen(style) || style.visibility !== "visible")
      return false;
    const box = element.getBoundingClientRect();
    return [...element.childNodes].some((child) => {
      if (child.nodeType !== 3 /* Node.TEXT_NODE */) return false;
      if (!child.textContent?.trim()) return false;
      range.selectNodeContents(child);
      const { left, right, width } = range.getBoundingClientRect();
      if (width <= 1) return false;
      return (
        right > box.right + 1 ||
        left < box.left - 1 ||
        // A box without a height is there for something else.
        (box.height > 1 && endsBelow(range, box.bottom))
      );
    });
  };
  const layers = [...within.querySelectorAll(LAYER)];
  if (within.matches(LAYER)) layers.unshift(within);
  for (const layer of layers) {
    if (layer.closest("svg")) continue;
    if ((layer !== within && sticksOut(layer)) || isTooLong(layer))
      add(found, layer);
  }
  return found;
}

/** Tells the rows of a list apart, which are elements of the same layer. */
function placesIn(page: Document, all: readonly Found[]) {
  const where: Record<string, ProblemPlace> = {};
  for (const found of all)
    for (const [id, { elements, word }] of [...found].slice(0, NAMES_MAX)) {
      const same = [
        ...page.querySelectorAll(`[data-nox-node="${CSS.escape(id)}"]`),
      ];
      const copies = elements
        .slice(0, NAMES_MAX)
        .map((element) => Math.max(0, same.indexOf(element)));
      const known = where[id]?.copies ?? [];
      where[id] = {
        copies: [...new Set([...known, ...copies])],
        ...(word && { word }),
      };
    }
  return where;
}

/** Whether an element draws something itself, and not only what is inside of it. */
function draws(style: CSSStyleDeclaration, element: Element) {
  const isClear = (color: string) =>
    /^transparent$|^rgba\(.*, 0\)$|\/ 0\)$/.test(color);
  return (
    !isClear(style.backgroundColor) ||
    style.backgroundImage !== "none" ||
    style.boxShadow !== "none" ||
    parseFloat(style.borderRightWidth) > 0 ||
    element.matches("img,svg,canvas,video,iframe,input,select,textarea")
  );
}

/** The layers of a page, or of one element, with something wrong. Each is named once. */
export function problemsIn(
  page: Document,
  width: number,
  within?: Element | null,
) {
  const body = page.querySelector("body")!;
  const past = pastRight(page, width, within);
  const bottom = pastBottom(page, within ?? body);
  const over = pastParent(page, within ?? body);
  const broken = brokenWords(page, within ?? body);
  const few = (found: Found) => [...found.keys()].slice(0, NAMES_MAX);
  for (const id of [...past.keys(), ...bottom.keys()]) over.delete(id);
  return {
    ...{ past: few(past), bottom: few(bottom) },
    ...{ broken: few(broken), over: few(over) },
    where: placesIn(page, [past, bottom, over, broken]),
    heading: !!page.querySelector('h1,[role="heading"][aria-level="1"]'),
  };
}
