// Draws the page in the frame into a picture, for an agent that wants to see it. A page cannot
// read its own pixels, so this copies the document with all its styles, fonts and images into an
// SVG file and draws that. It needs no server and no other program, and the page stays as it is.
// The page has the width of the picture already, because scripts compute layouts from it. What it
// cannot copy are frames of other sites.
import { selectorOf } from "../client/overlay";
import type { Captured } from "./protocol";

const VIEWPORT = 800;
const HEIGHT_MAX = 1600;
/** A picture of one element shows a little of what is around it. */
const MARGIN = 16;
const NAMES_MAX = 20;
const LAYER = "[data-nox-node],[data-nox-root]";
const FETCH_MS = 4000;
const SVG = "http://www.w3.org/2000/svg";
const XHTML = "http://www.w3.org/1999/xhtml";

const files = new Map<string, Promise<string>>();
/** A file as a data URL, or nothing if this page may not read it. */
function inline(url: string): Promise<string> {
  if (/^(data:|#|about:)/.test(url)) return Promise.resolve(url);
  let file = files.get(url);
  if (!file) {
    file = fetch(url, { signal: AbortSignal.timeout(FETCH_MS) })
      .then(async (response) => {
        if (!response.ok) return "";
        const blob = await response.blob();
        return new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => resolve("");
          reader.readAsDataURL(blob);
        });
      })
      .catch(() => "");
    files.set(url, file);
  }
  return file;
}
const absolute = (url: string, base: string) => {
  try {
    return new URL(url, base).href;
  } catch {
    return "";
  }
};
const reference = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)/g;
async function inlineCss(css: string, base: string) {
  const found = [...css.matchAll(reference)];
  if (!found.length) return css;
  const urls = await Promise.all(
    found.map(([, a, b, c]) => {
      const url = a ?? b ?? c;
      return url.startsWith("#") ? url : inline(absolute(url, base));
    }),
  );
  let index = 0;
  return css.replace(reference, () => `url("${urls[index++]}")`);
}

/** Every rule of the page. What Studio draws over it stays out. */
async function stylesOf(doc: Document) {
  const texts: Promise<string>[] = [];
  const read = (sheet: CSSStyleSheet) => {
    const owner = sheet.ownerNode;
    if (owner instanceof HTMLElement && "noxOverlay" in owner.dataset) return;
    if (sheet.disabled) return;
    const base = sheet.href ?? doc.baseURI;
    const before = sheet.media.mediaText;
    let css = "";
    try {
      for (const rule of sheet.cssRules)
        if (rule instanceof CSSImportRule)
          rule.styleSheet && read(rule.styleSheet);
        else css += rule.cssText + "\n";
    } catch {
      // Another site. Its rules can only be read if it allows that.
      if (sheet.href)
        texts.push(
          fetch(sheet.href, { signal: AbortSignal.timeout(FETCH_MS) })
            .then((response) => response.text())
            .then((text) => inlineCss(text, base))
            .catch(() => ""),
        );
      return;
    }
    if (before) css = `@media ${before} {\n${css}}`;
    texts.push(inlineCss(css, base));
  };
  for (const sheet of [...doc.styleSheets, ...doc.adoptedStyleSheets])
    read(sheet);
  return (await Promise.all(texts)).join("\n");
}

const dropped = new Set([
  "SCRIPT",
  "STYLE",
  "LINK",
  "META",
  "NOSCRIPT",
  "TEMPLATE",
  "IFRAME",
  "OBJECT",
  "EMBED",
]);
/**
 * Copies an element with what only its properties say, such as the text in a field. The files that
 * it needs come later, with `loads`.
 */
function copy(node: Element, loads: Promise<void>[]): Element | undefined {
  if (dropped.has(node.tagName)) return;
  let made = node.cloneNode(false) as Element;
  const style = (made as HTMLElement).style as CSSStyleDeclaration | undefined;
  // XML refuses names that HTML allows.
  for (const { name } of [...made.attributes])
    if (/^on/i.test(name) || !/^[a-z_][\w.:-]*$/i.test(name))
      made.removeAttribute(name);
  if (node instanceof HTMLImageElement) {
    made.removeAttribute("srcset");
    made.removeAttribute("loading");
    const image = made;
    image.removeAttribute("src");
    loads.push(
      inline(node.currentSrc || node.src).then((url) =>
        image.setAttribute("src", url),
      ),
    );
  } else if (node instanceof HTMLCanvasElement) {
    const image = document.createElement("img");
    for (const { name, value } of [...made.attributes])
      image.setAttribute(name, value);
    try {
      image.src = node.toDataURL();
    } catch {
      // It has pixels of another site.
    }
    image.style.cssText = getComputedStyle(node).cssText;
    made = image;
  } else if (node instanceof HTMLInputElement) {
    if (node.type !== "file") made.setAttribute("value", node.value);
    made.toggleAttribute("checked", node.checked);
  } else if (node instanceof HTMLTextAreaElement) {
    made.textContent = node.value;
    return made;
  } else if (node instanceof HTMLOptionElement)
    made.toggleAttribute("selected", node.selected);
  else if (node.namespaceURI === SVG)
    for (const name of ["href", "xlink:href"]) {
      const url = node.getAttribute(name);
      if (!url || url.startsWith("#")) continue;
      const shape = made;
      loads.push(
        inline(absolute(url, node.baseURI)).then((url) =>
          shape.setAttribute(name, url),
        ),
      );
    }
  if (style?.backgroundImage)
    loads.push(
      inlineCss(style.backgroundImage, node.baseURI).then(
        (css) => void (style.backgroundImage = css),
      ),
    );
  for (const child of node.childNodes)
    if (child instanceof Element) {
      const next = copy(child, loads);
      if (next) made.append(...raise(child, next));
    } else if (child.nodeType === Node.TEXT_NODE)
      // Characters that XML does not know.
      made.append(
        // eslint-disable-next-line no-control-regex
        child.nodeValue!.replace(/[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, ""),
      );
  return made;
}

const matches = (node: Element, selector: string) => {
  try {
    return node.matches(selector);
  } catch {
    return false;
  }
};
/** Dialogs and menus lie above the page without a place in it. A copy needs the place. */
function raise(node: Element, made: Element): Element[] {
  const modal = matches(node, "dialog:modal");
  const popover = matches(node, ":popover-open");
  if (!modal && !popover) return [made];
  const { style } = made as HTMLElement;
  made.removeAttribute("popover");
  style.position = "fixed";
  style.zIndex = "2147483647";
  if (popover) {
    const { x, y, width, height } = node.getBoundingClientRect();
    Object.assign(style, {
      display: getComputedStyle(node).display,
      margin: "0",
      inset: `${y}px auto auto ${x}px`,
      width: `${width}px`,
      height: `${height}px`,
      boxSizing: "border-box",
    });
    return [made];
  }
  const behind = document.createElement("div");
  const { backgroundColor } = getComputedStyle(node, "::backdrop");
  Object.assign(behind.style, {
    position: "fixed",
    inset: "0",
    zIndex: "2147483646",
    backgroundColor,
  });
  // The rules of the browser for `:modal`, which no attribute can bring back.
  const rules = getComputedStyle(node);
  Object.assign(style, {
    margin: style.margin || "auto",
    inset: style.inset || "0",
    width: style.width || "fit-content",
    height: style.height || "fit-content",
    overflow: rules.overflow,
  });
  return [behind, made];
}

/**
 * The page as one SVG file. Its root takes the place of the root element. Everything about the page
 * is read before this waits for anything, because the page goes on and could be another one then.
 */
async function write(width: number, height: number) {
  const { documentElement: html, body } = document;
  const loads: Promise<void>[] = [];
  const styles = stylesOf(document);
  const made = copy(body, loads)!;
  const file = document.implementation.createDocument(SVG, "svg");
  const svg = file.documentElement;
  for (const { name, value } of html.attributes)
    if (name !== "xmlns") svg.setAttribute(name, value);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.style.fontSize = getComputedStyle(html).fontSize;
  const outer = file.createElementNS(SVG, "foreignObject");
  outer.setAttribute("width", "100%");
  outer.setAttribute("height", "100%");
  const page = file.createElementNS(XHTML, "html");
  // The variables come from the root above, and a second background would hide nothing.
  page.setAttribute("style", "display:block;min-height:100%");
  const [css] = await Promise.all([styles, ...loads]);
  const style = file.createElementNS(XHTML, "style");
  style.textContent = `${css}
*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important}`;
  page.append(style, file.importNode(made, true));
  outer.append(page);
  svg.append(outer);
  return file;
}
const textOf = (file: XMLDocument) =>
  new XMLSerializer().serializeToString(file);

/**
 * The layers that go on past the right edge of the page, where nobody sees them: the outermost
 * ones, and those with a text that does. What an element inside the page clips or scrolls is not
 * meant, nor what waits beside the page to be moved in.
 */
function pastRight(page: Document, width: number, within?: Element | null) {
  const view = page.defaultView!;
  const found = new Set<string>();
  const range = page.createRange();
  const isPast = ({ left, right, width: own }: DOMRect, end: number) =>
    own > 1 && Math.min(right, end) > width + 1 && left < end;
  const note = (element: Element) => {
    const layer = element.closest(LAYER);
    const id =
      layer?.getAttribute("data-nox-node") ??
      layer?.getAttribute("data-nox-root")?.split(" ")[0];
    if (id) found.add(id);
  };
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
      if (!isBeside || box.left < width) note(element);
      return;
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
  return [...found].slice(0, NAMES_MAX);
}

/** Lays the file out in a hidden frame, because an image does not tell where anything is. */
async function layOut(text: string, width: number, node?: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = `position:fixed;left:-9999px;top:0;width:${width}px;height:${VIEWPORT}px;border:0;visibility:hidden`;
  const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
  try {
    const loaded = new Promise<void>((resolve) => {
      frame.addEventListener("load", () => resolve(), { once: true });
      setTimeout(resolve, FETCH_MS);
    });
    frame.src = url;
    document.documentElement.append(frame);
    await loaded;
    const page = frame.contentDocument;
    if (!page?.querySelector("foreignObject"))
      throw new Error("The page could not be copied.");
    await page.fonts.ready;
    const found = node ? page.querySelector(selectorOf(node)) : undefined;
    if (node && !found) throw new Error(`The screen does not show ${node}.`);
    const { body } = { body: page.querySelector("body")! };
    let bottom = body.getBoundingClientRect().bottom;
    for (const child of body.querySelectorAll("*")) {
      const style = page.defaultView!.getComputedStyle(child);
      if (style.position === "fixed" && style.zIndex === "2147483646")
        // A dialog covers everything that can be seen.
        bottom = Math.max(bottom, VIEWPORT);
    }
    bottom = Math.max(bottom, body.scrollHeight);
    const box = found?.getBoundingClientRect();
    if (box && !box.width && !box.height)
      throw new Error(`${node} has no size on the screen.`);
    const past = pastRight(page, width, found);
    return { height: Math.max(1, Math.ceil(bottom)), box, past };
  } finally {
    frame.remove();
    URL.revokeObjectURL(url);
  }
}

/** Later changes of the page are not in the picture. See `write`. */
export async function capture(width: number, node?: string): Promise<Captured> {
  const grounds = [document.documentElement, document.body].map(
    (n) => getComputedStyle(n).backgroundColor,
  );
  const file = await write(width, VIEWPORT);
  const { height, box, past } = await layOut(textOf(file), width, node);
  file.documentElement.setAttribute("height", String(height));
  const image = new Image();
  // Chromium lets a canvas be read after a data URL, but not after a blob.
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(textOf(file))}`;
  await image.decode();
  const left = box ? Math.max(0, Math.floor(box.left - MARGIN)) : 0;
  const top = box ? Math.max(0, Math.floor(box.top - MARGIN)) : 0;
  const right = box ? Math.min(width, Math.ceil(box.right + MARGIN)) : width;
  const bottom = box
    ? Math.min(height, Math.ceil(box.bottom + MARGIN))
    : height;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, right - left);
  canvas.height = Math.max(1, Math.min(HEIGHT_MAX, bottom - top));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "white";
  for (const color of ["", ...grounds]) {
    if (color) context.fillStyle = color;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(image, -left, -top);
  return {
    data: canvas.toDataURL("image/png").split(",")[1],
    width: canvas.width,
    height: canvas.height,
    cut: bottom - top > HEIGHT_MAX,
    past,
  };
}
