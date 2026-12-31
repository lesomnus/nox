import { resolve } from "node:path";
import type { LaunchOptions, Page } from "@playwright/test";

/** The font that stands in for all fonts of the machine. `font/generate.py` makes it. */
export const onlySystemFont = "Nox Baseline";

/**
 * Hides the fonts of the machine from the browser. Form controls, `monospace` and characters that
 * the web fonts lack, such as Hangul, would have another size on each machine.
 */
export const withOnlySystemFont = (options: LaunchOptions): LaunchOptions => ({
  ...options,
  env: {
    ...process.env,
    ...options.env,
    FONTCONFIG_FILE: resolve("e2e/baseline/font/fonts.conf"),
  },
});

/** One element: how deep it is, its tag, its box and the styles that are not the usual ones. */
export type Item = {
  depth: number;
  tag: string;
  box: [x: number, y: number, width: number, height: number];
  style: string;
};

/** Everything that decides how an element looks, apart from sizes, which its box has. */
const properties = [
  "display",
  "position",
  "box-sizing",
  "visibility",
  "opacity",
  "z-index",
  "cursor",
  "pointer-events",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-top",
  "border-right",
  "border-bottom",
  "border-left",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "outline",
  "outline-offset",
  "background-color",
  "background-image",
  "box-shadow",
  "color",
  "fill",
  "stroke",
  "stroke-width",
  "filter",
  "backdrop-filter",
  "clip-path",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-variant-numeric",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-decoration-line",
  "text-overflow",
  "text-transform",
  "text-wrap",
  "white-space-collapse",
  "overflow-wrap",
  "word-break",
  "overflow-x",
  "overflow-y",
  "flex-direction",
  "flex-wrap",
  "flex-grow",
  "flex-shrink",
  "flex-basis",
  "align-items",
  "align-self",
  "justify-content",
  "justify-items",
  "justify-self",
  "row-gap",
  "column-gap",
  "grid-auto-flow",
  "object-fit",
];

/** Makes time, chance and motion the same in every run. Call it once per page. */
export async function steady(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await page.clock.setFixedTime(new Date("2026-06-15T10:00:00Z"));
  await page.addInitScript(() => {
    let seed = 1;
    Math.random = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
  });
}

/** Opens a story and waits until it has rendered, played and come to rest. */
export async function openStory(page: Page, id: string) {
  await page.goto(`/iframe.html?id=${id}&viewMode=story`);
  await page.waitForFunction(() => {
    const { currentRender } =
      (
        window as unknown as {
          __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } };
        }
      ).__STORYBOOK_PREVIEW__ ?? {};
    return ["completed", "finished", "errored"].includes(
      currentRender?.phase ?? "",
    );
  });
  // A storage can take a moment to tell the theme, and until then the default one is shown.
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[aria-label="Theme storage status"]')].every(
      (status) => status.textContent !== "Loading",
    ),
  );
  // The editor of Monaco comes in several files, long after the story has rendered.
  if (id.startsWith("editor-")) await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    await document.fonts.ready;
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    await frame();
    for (const animation of document.getAnimations()) {
      const end = animation.effect?.getComputedTiming().endTime;
      // Endless ones stand still at their start instead.
      if (end === Infinity) {
        animation.pause();
        animation.currentTime = 0;
      } else animation.finish();
    }
    await frame();
    await frame();
    // The browser can say 0px for an automatic margin until it lays out again.
    for (const { style } of document.querySelectorAll<HTMLElement>(
      "#storybook-root, #storybook-root > *",
    )) {
      const { width } = style;
      style.width = "50%";
      void document.body.offsetWidth;
      style.width = width;
      void document.body.offsetWidth;
    }
  });
}

/** The story and what it has put into the body, such as menus and dialogs. */
export const measure = (page: Page): Promise<Item[]> =>
  page.evaluate((properties) => {
    // How the browser shows an element without any style, to leave out what says nothing.
    const plain = document.createElement("iframe");
    document.body.append(plain);
    const defaults = new Map<string, Record<string, string>>();
    const usual = (node: Element) => {
      const known = defaults.get(node.tagName);
      if (known) return known;
      const probe = plain.contentDocument!.createElementNS(
        node.namespaceURI,
        node.localName,
      );
      plain.contentDocument!.body.append(probe);
      const css = plain.contentWindow!.getComputedStyle(probe);
      const values = Object.fromEntries(
        properties.map((name) => [name, css.getPropertyValue(name)]),
      );
      probe.remove();
      defaults.set(node.tagName, values);
      return values;
    };
    const round = (text: string) =>
      text.replace(/-?\d+\.\d{3,}(e-?\d+)?/g, (n) => String(+(+n).toFixed(2)));

    const items: {
      depth: number;
      tag: string;
      box: [number, number, number, number];
      style: string;
    }[] = [];
    const visit = (node: Element, depth: number) => {
      const css = getComputedStyle(node);
      if (css.display === "none") return;
      const { x, y, width, height } = node.getBoundingClientRect();
      const base = usual(node);
      items.push({
        depth,
        tag: node.localName,
        box: [x + scrollX, y + scrollY, width, height].map(
          (n) => +n.toFixed(1),
        ) as [number, number, number, number],
        style: properties
          .map((name) => [name, css.getPropertyValue(name)])
          .filter(([name, value]) => value !== base[name])
          // The color of a line that is not there.
          .filter(
            ([name, value]) =>
              !/^(border-(top|right|bottom|left)|outline)$/.test(name) ||
              !/\bnone\b/.test(value),
          )
          .map(([name, value]) => `${name}: ${round(value)}`)
          .join("; "),
      });
      // Drawings are compared by their box and their color, and Monaco is not part of Nox.
      if (node.matches("svg, .monaco-editor, .monaco-diff-editor")) return;
      for (const child of node.children) visit(child, depth + 1);
    };
    for (const node of document.body.children)
      if (
        node !== plain &&
        !/^(script|style)$/i.test(node.localName) &&
        !/(^|\s)sb-/.test(node.getAttribute("class") ?? "") &&
        node.id !== "storybook-docs"
      )
        visit(node, 0);
    plain.remove();
    return items;
  }, properties);

/** The fonts, other than web fonts, that the browser has used for the text of the page. */
export async function systemFonts(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const { root } = await cdp.send("DOM.getDocument", { depth: 1 });
    const { nodeIds } = await cdp.send("DOM.querySelectorAll", {
      nodeId: root.nodeId,
      selector: "body, body *",
    });
    const names = new Set<string>();
    for (const nodeId of nodeIds) {
      const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", {
        nodeId,
      });
      for (const { familyName, isCustomFont } of fonts)
        if (!isCustomFont) names.add(familyName);
    }
    return [...names];
  } finally {
    await cdp.detach();
  }
}

/** Every custom property of the theme with the value it has. */
export const themeValues = (page: Page, theme: "dark" | "light") =>
  page.evaluate((theme) => {
    const root = document.documentElement;
    const before = root.dataset.uiTheme;
    root.dataset.uiTheme = theme;
    const css = getComputedStyle(root);
    const names = new Set<string>();
    const collect = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (
          rule instanceof CSSStyleRule &&
          /:root|html/.test(rule.selectorText)
        )
          for (const name of rule.style)
            if (name.startsWith("--")) names.add(name);
        if ("cssRules" in rule) collect(rule.cssRules as CSSRuleList);
      }
    };
    for (const sheet of document.styleSheets) collect(sheet.cssRules);
    const values = Object.fromEntries(
      [...names]
        .sort()
        .map((name) => [name, css.getPropertyValue(name).trim()]),
    );
    root.dataset.uiTheme = before;
    return values;
  }, theme);
