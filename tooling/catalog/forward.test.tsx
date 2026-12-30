import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformWithEsbuild } from "vite";
import { expect, it } from "vitest";
import * as nox from "@lesomnus/nox";
import { componentNames, presets, type ComponentName } from "./index";

/**
 * These put their props on the native element they stand for, which has a wrapper that only
 * decorates it or lays it out. The element of the others is their outermost one.
 */
const inner: readonly ComponentName[] = [
  "Checkbox",
  "Radio",
  "ListPage",
  "DetailPage",
  "PageSearch",
  "CommentActions",
];
/** They need a document to open in. The browser test of Studio includes them. */
const portals: readonly ComponentName[] = ["Dialog", "Drawer"];

/** What the starting point of a component renders with an attribute on its tag. */
async function render(name: ComponentName) {
  const code = presets[name]("Tag").replace("<Tag", '<Tag data-nox-node="n0"');
  const { code: script } = await transformWithEsbuild(
    `return ${code}`,
    "preset.tsx",
    { jsx: "transform", jsxFactory: "h", jsxFragment: "Fragment" },
  );
  const element = new Function("h", "Fragment", "Tag", script)(
    createElement,
    Fragment,
    nox[name],
  );
  return renderToStaticMarkup(element);
}

// Studio finds what a layer rendered by this attribute, so a component that drops it cannot be
// selected on the canvas.
const rendered = componentNames.filter((name) => !portals.includes(name));
it.each(rendered)("%s passes attributes to its element", async (name) => {
  const html = await render(name);
  expect(html.match(/data-nox-node="n0"/g)).toHaveLength(1);
  if (!inner.includes(name))
    expect(html).toMatch(/^<[a-z][\w-]*[^>]* data-nox-node="n0"/);
});
