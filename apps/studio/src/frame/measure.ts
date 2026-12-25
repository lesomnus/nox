import { themeTokens } from "@lesomnus/nox";
import type { Box, Look, Measured, Page, Snapshot } from "./protocol";

const px = (value: string) => parseFloat(value) || 0;
export function boxOf(node: Element): Box {
  const { x, y, width, height } = node.getBoundingClientRect();
  return { x, y, width, height };
}

const ignored = new Set([
  "SCRIPT",
  "STYLE",
  "LINK",
  "META",
  "NOSCRIPT",
  "TEMPLATE",
]);
const none = { top: 0, right: 0, bottom: 0, left: 0 };
function lookOf(style: CSSStyleDeclaration, whole: boolean, text: boolean) {
  const look: Look = {
    display: style.display,
    position: style.position,
    clips: style.overflowX !== "visible" || style.overflowY !== "visible",
    direction: "",
    border: none,
    padding: none,
    columnGap: 0,
    rowGap: 0,
    columns: "none",
    rows: "none",
  };
  if (whole) {
    look.direction = style.flexDirection;
    look.border = {
      top: px(style.borderTopWidth),
      right: px(style.borderRightWidth),
      bottom: px(style.borderBottomWidth),
      left: px(style.borderLeftWidth),
    };
    look.padding = {
      top: px(style.paddingTop),
      right: px(style.paddingRight),
      bottom: px(style.paddingBottom),
      left: px(style.paddingLeft),
    };
    look.columnGap = px(style.columnGap);
    look.rowGap = px(style.rowGap);
    look.columns = style.gridTemplateColumns;
    look.rows = style.gridTemplateRows;
  }
  if (text)
    look.text = {
      font: style.font,
      letterSpacing: style.letterSpacing,
      lineHeight: style.lineHeight,
      textAlign: style.textAlign,
      color: style.color,
    };
  return look;
}

/** What does not change when an element only moves. The same object as long as nothing did. */
type Known = { id?: string; look: Look; texts?: string[]; empty: boolean };
/** The look is the slow part of a measurement, so it is kept until something may change it. */
let read = new WeakMap<Element, Known>();
const looks = new Map<string, Look>();
/** The same object for the same look. */
function shared(look: Look) {
  const key = JSON.stringify(look);
  const known = looks.get(key);
  if (known) return known;
  // The tracks of a grid make new ones all the time.
  if (looks.size > 2000) looks.clear();
  looks.set(key, look);
  return look;
}
function readElement(node: Element): Known {
  const id = node.getAttribute("data-nox-node") ?? undefined;
  // Children of layers and their parents take part in layouts that Studio changes.
  let whole = !!id;
  const texts: string[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling)
    if (child instanceof Text) {
      if (child.data.trim()) texts.push(child.data);
    } else if (child instanceof Element && child.hasAttribute("data-nox-node"))
      whole = true;
  // The text editor covers the element, including its padding.
  whole ||= texts.length > 0;
  const style = getComputedStyle(node);
  return {
    ...(id && { id }),
    look: shared(lookOf(style, whole, texts.length > 0 || !!id)),
    ...(texts.length && { texts }),
    empty: !node.firstChild,
  };
}
const alike = (a: Known, b: Known) =>
  a.look === b.look &&
  a.id === b.id &&
  a.empty === b.empty &&
  a.texts?.length === b.texts?.length &&
  !a.texts?.some((text, i) => text !== b.texts![i]);

/** Reads an element again next time. */
export const forgetLook = (node: Node | null) =>
  void (node instanceof Element && read.delete(node));
/** The same for everything, such as after a change of the theme. */
export const forgetLooks = () => void (read = new WeakMap());

/** The last measurement: the elements in document order with what is known about each. */
let elements: Element[] = [];
let places = new Map<Element, number>();
let parents: number[] = [];
let known: Known[] = [];
let boxes = new Float64Array(0);
let page: Page = { nodes: [], looks: [] };

/** The elements of the page, including those that dialogs and menus add to the body. */
function readPage(root: HTMLElement) {
  const nodes: Element[] = [];
  const above: number[] = [];
  const now: Known[] = [];
  const at: number[] = [];
  let content = 0;
  let covered = false;
  const add = (node: Element, parent: number, own: Known, box: Box) => {
    above.push(parent);
    now.push(own);
    at.push(box.x, box.y, box.width, box.height);
    return nodes.push(node) - 1;
  };
  const visit = (node: Element, parent: number, flows: boolean) => {
    if (ignored.has(node.tagName)) return;
    const box = node.getBoundingClientRect();
    const { width, height } = box;
    let own = read.get(node);
    if (own?.look.display.includes("grid")) {
      // Its tracks depend on its size.
      const place = (places.get(node) ?? -1) * 4;
      if (boxes[place + 2] !== width || boxes[place + 3] !== height)
        own = undefined;
    }
    if (!own) read.set(node, (own = readElement(node)));
    const { look } = own;
    const shown = width > 0 && height > 0;
    const fixed =
      look.position === "fixed" ||
      (node instanceof HTMLDialogElement && node.open);
    if (fixed && shown && getComputedStyle(node).visibility !== "hidden")
      covered = true;
    flows &&= !fixed;
    if (flows && shown) content = Math.max(content, box.y + height);
    const index = add(node, parent, own, box);
    if (node instanceof SVGElement) return;
    let child = node.firstElementChild;
    for (; child; child = child.nextElementSibling)
      visit(child, index, flows && !look.clips);
  };
  // The body itself can be as tall as the viewport, which says nothing about the page.
  const { body } = document;
  const look = shared(lookOf(getComputedStyle(body), true, false));
  add(body, -1, { look, empty: false }, boxOf(body));
  for (const child of body.children) visit(child, 0, true);

  const moved =
    nodes.length !== elements.length ||
    nodes.some((node, i) => node !== elements[i]);
  if (moved) places = new Map(nodes.map((node, i) => [node, i]));
  elements = nodes;
  boxes = Float64Array.from(at);
  const same =
    now.length === known.length &&
    now.every((own, i) => own === known[i] || alike(own, known[i])) &&
    above.every((parent, i) => parent === parents[i]);
  known = now;
  parents = above;
  if (!same) page = describe();
  const top = boxOf(root).y;
  return { page, boxes, covered, content: content - Math.min(0, top) };
}
function describe(): Page {
  const order = new Map<Look, number>();
  const nodes = known.map(({ id, look, texts, empty }, i): Measured => {
    if (!order.has(look)) order.set(look, order.size);
    return {
      parent: parents[i],
      ...(id && { id }),
      look: order.get(look)!,
      ...(texts && { texts }),
      ...(empty && { empty }),
    };
  });
  return { nodes, looks: [...order.keys()] };
}

/** Whether the last measurement has an element with the size that an observer reports. */
export function isMeasured({ target, borderBoxSize }: ResizeObserverEntry) {
  const place = places.get(target);
  const [size] = borderBoxSize;
  if (place === undefined || !size) return false;
  const close = (a: number, b: number) => Math.abs(a - b) < 0.02;
  return (
    close(boxes[place * 4 + 2], size.inlineSize) &&
    close(boxes[place * 4 + 3], size.blockSize)
  );
}

let checked = 0;
/**
 * Reads elements again whose look may have changed without a sign, such as by a container query,
 * until `enough` says so. Tells whether there was a change, or `undefined` if some are left.
 */
export function checkLooks(enough: () => boolean): boolean | undefined {
  while (checked < elements.length) {
    if (enough()) return undefined;
    const node = elements[checked++];
    const before = read.get(node);
    if (!before || !node.isConnected) continue;
    const now = readElement(node);
    if (alike(before, now)) continue;
    read.set(node, now);
    return true;
  }
  checked = 0;
  return false;
}

const equal = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};
/** Whether two measurements are the same. */
export function sameSnapshot(a: Snapshot, b: Snapshot) {
  const { page, boxes, tokens, ...rest } = a;
  const { page: page2, boxes: boxes2, tokens: tokens2, ...rest2 } = b;
  return (
    page === page2 &&
    tokens === tokens2 &&
    equal(boxes, boxes2) &&
    JSON.stringify(rest) === JSON.stringify(rest2)
  );
}

let probe: HTMLElement | undefined;
const values = [
  ...new Set(
    (["space", "radius", "fontSize", "iconSize"] as const).flatMap((kind) =>
      Object.values(themeTokens[kind]),
    ),
  ),
];
const colors = [...new Set(Object.values(themeTokens.color))];
/** What the theme tokens are here. The app can give them other values than Studio has. */
function readTokens() {
  if (!probe?.isConnected) {
    probe = document.createElement("div");
    probe.hidden = true;
    document.documentElement.append(probe);
  }
  const tokens: Record<string, string> = {};
  const style = getComputedStyle(probe);
  for (const css of values) {
    probe.style.width = css;
    tokens[css] = style.width;
  }
  for (const css of colors) {
    probe.style.color = css;
    tokens[css] = style.color;
  }
  probe.style.cssText = "";
  return tokens;
}
let tokens: Record<string, string> | undefined;
/** A new theme or stylesheet gives the tokens new values. */
export const forgetTokens = () => (tokens = undefined);

export function takeSnapshot(
  root: HTMLElement,
  shown: Pick<Snapshot, "revision" | "rendered" | "slot">,
): Snapshot {
  tokens ??= readTokens();
  const { scrollHeight, clientHeight } = document.documentElement;
  return {
    ...shown,
    ...readPage(root),
    viewport: innerHeight,
    scroll: { y: scrollY, max: Math.max(0, scrollHeight - clientHeight) },
    tokens,
  };
}
