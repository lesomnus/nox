import { themeTokens } from "@lesomnus/nox";
import { instancesIn } from "./instances";
import type { Box, Look, Measured, Snapshot } from "./protocol";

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

/** The elements of the page, including those that dialogs and menus add to the body. */
function readPage(root: HTMLElement) {
  const nodes: Measured[] = [];
  const looks: Look[] = [];
  const known = new Map<string, number>();
  let content = 0;
  let covered = false;
  const instances = instancesIn(root);
  /** The measured instances by what they are and where they are. */
  const drawn = new Map<object, Map<number, Measured>>();
  const visit = (node: Element, parent: number, flows: boolean) => {
    if (ignored.has(node.tagName)) return;
    const id = node.getAttribute("data-nox-node") ?? undefined;
    const box = boxOf(node);
    const style = getComputedStyle(node);
    // Children of layers and their parents take part in layouts that Studio changes.
    const own = instances.get(node) ?? [];
    let whole = !!id || own.length > 0;
    const texts: string[] = [];
    const spots: Box[] = [];
    for (const child of node.childNodes)
      if (child instanceof Text) {
        if (!child.data.trim()) continue;
        texts.push(child.data);
        if (node.childNodes.length > 1) spots.push(spotOf(child));
      } else if (
        child instanceof Element &&
        child.hasAttribute("data-nox-node")
      )
        whole = true;
    // The text editor covers the element, including its padding.
    whole ||= texts.length > 0;
    const look = lookOf(style, whole, texts.length > 0 || !!id);
    const key = JSON.stringify(look);
    let place = known.get(key);
    if (place === undefined) {
      place = looks.push(look) - 1;
      known.set(key, place);
    }
    const shown = box.width > 0 && box.height > 0;
    const fixed =
      look.position === "fixed" ||
      (node instanceof HTMLDialogElement && node.open);
    if (fixed && shown && style.visibility !== "hidden") covered = true;
    flows &&= !fixed;
    if (flows && shown) content = Math.max(content, box.y + box.height);
    for (const { id, key } of own) {
      const places = drawn.get(key) ?? new Map<number, Measured>();
      drawn.set(key, places);
      const before = places.get(parent);
      if (before) {
        if (shown) before.box = around(before.box, box);
        parent = nodes.indexOf(before);
        continue;
      }
      const instance: Measured = {
        parent,
        id,
        instance: true,
        box,
        look: place,
      };
      places.set(parent, instance);
      parent = nodes.push(instance) - 1;
    }
    const index =
      nodes.push({
        parent,
        ...(id && { id }),
        box,
        look: place,
        ...(texts.length && { texts }),
        ...(spots.length && { spots }),
        ...(!node.childNodes.length && { empty: true }),
      }) - 1;
    if (node instanceof SVGElement) return;
    for (const child of node.children)
      visit(child, index, flows && !look.clips);
  };
  // The body itself can be as tall as the viewport, which says nothing about the page.
  const body = document.body;
  nodes.push({
    parent: -1,
    box: boxOf(body),
    look: looks.push(lookOf(getComputedStyle(body), true, false)) - 1,
  });
  for (const child of body.children) visit(child, 0, true);
  const top = boxOf(root).y;
  return { nodes, looks, covered, content: content - Math.min(0, top) };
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
