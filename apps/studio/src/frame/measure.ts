import { themeTokens } from "@lesomnus/nox";
import { conditionalOf, forgetValues } from "./conditional";
import { instancesIn, ROOTS } from "./instances";
import type { Box, Look, Measured, Page, Paint, Snapshot } from "./protocol";
import { Round } from "./round";

const px = (value: string) => parseFloat(value) || 0;
export function boxOf(node: Element): Box {
  const { x, y, width, height } = node.getBoundingClientRect();
  return { x, y, width, height };
}

/** The area of two boxes. One without a size does not count. */
function around(a: Box, b: Box): Box {
  if (!a.width && !a.height) return b;
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}
function spotOf(text: Text): Box {
  const range = document.createRange();
  range.selectNodeContents(text);
  const { x, y, width, height } = range.getBoundingClientRect();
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
const layoutNames = [
  ...["flexWrap", "alignItems", "justifyContent", "flexGrow", "flexShrink"],
  ...["minWidth", "maxWidth", "minHeight", "maxHeight", "overflow", "zIndex"],
] as const;
/** The browser may resolve these to pixels, which change with whatever is around the element. */
const placed = Object.fromEntries(
  ["Top", "Right", "Bottom", "Left"].flatMap((side) => [
    [`margin${side}`, `margin-${side.toLowerCase()}`],
    [side.toLowerCase(), side.toLowerCase()],
  ]),
);
function layoutOf(node: Element, style: CSSStyleDeclaration) {
  const layout: Record<string, string> = {};
  for (const name of layoutNames) layout[name] = style[name];
  // `auto` stays what it is here, where the browser can tell.
  const said = node.computedStyleMap?.();
  for (const [name, css] of Object.entries(placed))
    layout[name] = said?.get(css)?.toString() ?? style.getPropertyValue(css);
  return layout;
}
const paintOf = (node: Element, style: CSSStyleDeclaration): Paint => ({
  conditional: conditionalOf(node),
  background:
    style.backgroundImage === "none"
      ? style.backgroundColor
      : style.backgroundImage,
  color: style.color,
  borderWidth: style.borderTopWidth,
  borderStyle: style.borderTopStyle,
  borderColor: style.borderTopColor,
  radius: [
    style.borderTopLeftRadius,
    style.borderTopRightRadius,
    style.borderBottomRightRadius,
    style.borderBottomLeftRadius,
  ],
  shadow: style.boxShadow,
  opacity: style.opacity,
  fontSize: style.fontSize,
  fontWeight: style.fontWeight,
  lineHeight: style.lineHeight,
  letterSpacing: style.letterSpacing,
  textAlign: style.textAlign,
  layout: layoutOf(node, style),
});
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
type Known = {
  id?: string;
  look: Look;
  texts?: string[];
  /** The places of the texts are measured as well. */
  spots?: boolean;
  empty: boolean;
  instance?: true;
};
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
  let whole = !!id || node.hasAttribute(ROOTS);
  const texts: string[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling)
    if (child instanceof Text) {
      if (child.data.trim()) texts.push(child.data);
    } else if (child instanceof Element && child.hasAttribute("data-nox-node"))
      whole = true;
  // The text editor covers the element, including its padding.
  whole ||= texts.length > 0;
  const style = getComputedStyle(node);
  const look = lookOf(style, whole, texts.length > 0 || !!id);
  if (id) look.paint = paintOf(node, style);
  return {
    ...(id && { id }),
    look: shared(look),
    ...(texts.length && { texts }),
    ...(texts.length && { spots: true }),
    empty: !node.firstChild,
  };
}
const alike = (a: Known, b: Known) =>
  a.look === b.look &&
  a.id === b.id &&
  a.empty === b.empty &&
  a.spots === b.spots &&
  a.instance === b.instance &&
  a.texts?.length === b.texts?.length &&
  !a.texts?.some((text, i) => text !== b.texts![i]);

/** Reads an element again next time. */
export const forgetLook = (node: Node | null) =>
  void (node instanceof Element && read.delete(node));
/** The same for everything, such as after a change of the theme. */
export const forgetLooks = () => void (read = new WeakMap());

/**
 * The last measurement: the elements in document order with what is known about each. A component
 * of the app has an entry before the element it begins with.
 */
let elements: Element[] = [];
let places = new Map<Element, number>();
let parents: number[] = [];
let known: Known[] = [];
let boxes = new Float64Array(0);
let page: Page = { nodes: [], looks: [] };
let serial = 0;
/** The elements of components that begin with more than one. */
let groups = new Map<number, Element[]>();
/** The layers that are inside no other, and the height of the page. */
let tops: number[] = [];
let height = 0;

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
  const spots: Box[] = [];
  const several = new Map<number, Element[]>();
  const instances = instancesIn(root);
  /** The measured instances by what they are and where they are. */
  const drawn = new Map<object, Map<number, number>>();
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
    for (const { id, key } of instances.get(node) ?? []) {
      const places = drawn.get(key) ?? new Map<number, number>();
      drawn.set(key, places);
      const before = places.get(parent);
      if (before !== undefined) {
        const all = several.get(before) ?? [nodes[before]];
        several.set(before, [...all, node]);
        if (shown) {
          const [x, y, w, h] = at.slice(before * 4, before * 4 + 4);
          const all = around({ x, y, width: w, height: h }, box);
          at.splice(before * 4, 4, all.x, all.y, all.width, all.height);
        }
        parent = before;
        continue;
      }
      const instance = { id, look, empty: false, instance: true } as const;
      const place = add(node, parent, instance, box);
      places.set(parent, place);
      parent = place;
    }
    const index = add(node, parent, own, box);
    if (own.spots)
      for (const child of node.childNodes)
        if (child instanceof Text && child.data.trim())
          spots.push(spotOf(child));
    // The parts of an icon belong to it, unless the file itself draws them.
    if (
      node instanceof SVGElement &&
      !(node.ownerSVGElement ?? node).querySelector("[data-nox-node]")
    )
      return;
    let child = node.firstElementChild;
    for (; child; child = child.nextElementSibling)
      visit(child, index, flows && !look.clips);
  };
  // The body itself can be as tall as the viewport, which says nothing about the page.
  const { body } = document;
  const style = getComputedStyle(body);
  const look = shared(lookOf(style, true, false));
  add(body, -1, { look, empty: false }, boxOf(body));
  for (const child of body.children) visit(child, 0, true);

  const moved =
    nodes.length !== elements.length ||
    nodes.some((node, i) => node !== elements[i]);
  if (moved) places = new Map(nodes.map((node, i) => [node, i]));
  elements = nodes;
  groups = several;
  for (const { x, y, width, height } of spots) at.push(x, y, width, height);
  boxes = Float64Array.from(at);
  const same =
    now.length === known.length &&
    now.every((own, i) => own === known[i] || alike(own, known[i])) &&
    above.every((parent, i) => parent === parents[i]);
  known = now;
  parents = above;
  if (!same) page = describe();
  if (!same || moved) {
    serial++;
    const inLayer: boolean[] = [];
    tops = [];
    known.forEach(({ id }, i) => {
      inLayer[i] = !!inLayer[parents[i]] || !!id;
      if (id && !inLayer[parents[i]]) tops.push(i);
    });
  }
  const top = boxOf(root).y;
  // An app that does not reset it has a margin below its page as well.
  const below = Number.parseFloat(style.marginBottom) || 0;
  height = content - Math.min(0, top) + (content ? below : 0);
  return { page, serial, boxes, covered, content: height };
}
const bottomOf = (y: number, height: number) => (height ? y + height : 0);
/** Measures some elements of the page as it was read last, and guesses its height from them. */
export function measureSome(at: readonly number[]) {
  const found = new Float64Array(at.length * 4);
  const placeOf = (i: number) =>
    (groups.get(i) ?? [elements[i]]).map(boxOf).reduce(around);
  at.forEach((i, n) => {
    if (!elements[i]) return;
    const { x, y, width, height } = placeOf(i);
    found.set([x, y, width, height], n * 4);
  });
  let [before, now] = [0, 0];
  for (const i of tops) {
    if (known[i].look.position === "fixed") continue;
    const box = placeOf(i);
    before = Math.max(before, bottomOf(boxes[i * 4 + 1], boxes[i * 4 + 3]));
    now = Math.max(now, bottomOf(box.y, box.height));
  }
  return { boxes: found, content: height + now - before };
}
export const serialNow = () => serial;
/** How a layer among these places looks now. */
export function looksOf(ids: ReadonlySet<string>, at: readonly number[]) {
  return at.flatMap((i): [number, Look][] =>
    known[i]?.id && ids.has(known[i].id)
      ? [[i, readElement(elements[i]).look]]
      : [],
  );
}
function describe(): Page {
  const order = new Map<Look, number>();
  const nodes = known.map(
    ({ id, look, texts, spots, empty, instance }, i): Measured => {
      if (!order.has(look)) order.set(look, order.size);
      return {
        parent: parents[i],
        ...(id && { id }),
        look: order.get(look)!,
        ...(texts && { texts }),
        ...(spots && { spots: texts!.length }),
        ...(instance && { instance }),
        ...(empty && { empty }),
      };
    },
  );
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

/** A skeleton that fades in and out without an end is no news, and it would never be over. */
function isPulse(node: Element, before: Known, now: Known) {
  const paint = now.look.paint;
  return (
    !!paint &&
    node.getAnimations().length > 0 &&
    alike({ ...before, look: shared({ ...before.look, paint }) }, now)
  );
}

const round = new Round();
/** Has `checkLooks` look at every element once more, also at those that just had their turn. */
export const checkAgain = () => round.begin(elements.length);
/**
 * Reads elements again whose look may have changed without a sign, such as by a container query,
 * until `enough` says so. Tells whether there was a change, or `undefined` if some are left.
 */
export function checkLooks(enough: () => boolean): boolean | undefined {
  while (!round.done) {
    if (enough()) return undefined;
    const at = round.next(elements.length);
    if (at === undefined) break;
    const node = elements[at];
    const before = read.get(node);
    if (!before || !node.isConnected) continue;
    const now = readElement(node);
    if (alike(before, now) || isPulse(node, before, now)) continue;
    read.set(node, now);
    return true;
  }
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
export function forgetTokens() {
  tokens = undefined;
  forgetValues();
}

export function takeSnapshot(
  root: HTMLElement,
  shown: Pick<
    Snapshot,
    | "file"
    | "component"
    | "shows"
    | "place"
    | "hasShell"
    | "revision"
    | "rendered"
    | "slot"
  >,
): Snapshot {
  tokens ??= readTokens();
  const { scrollHeight, clientHeight } = document.documentElement;
  return {
    ...shown,
    ...readPage(root),
    viewport: innerHeight,
    width: innerWidth,
    scroll: { y: scrollY, max: Math.max(0, scrollHeight - clientHeight) },
    tokens,
  };
}
