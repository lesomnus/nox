import { cpSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Page } from "@playwright/test";
import { expectFreshLooks } from "./looks";
import { expect, test, type Studio } from "./studio";

// A screen that another one was open before looks like the same one in a page that loads anew.
const FILES = {
  // Both have a rule for the same class, so the one that comes last wins.
  "base.css": ".box { color: rgb(1, 1, 1); padding: 1px } body { margin: 3px }",
  "loud.css": ".box { color: rgb(2, 2, 2); padding: 9px }",
  "first.tsx": `import "./base.css";
import "./loud.css";
export default function First() {
  return <div className="box">First</div>;
}
`,
  "second.tsx": `import "./loud.css";
import "./base.css";
export default function Second() {
  return <div className="box">Second</div>;
}
`,
  // Each of these leaves something behind that the next screen can see.
  "module.tsx": `import "./patch";
export default function Module() {
  return <div>Module</div>;
}
`,
  "patch.ts": `Object.assign(window, { patched: true });
export {};
`,
  "count.ts": `let count = 0;
export const next = () => ++count;
`,
  "counter.tsx": `import { useState } from "react";
import { next } from "./count";
export default function Counter() {
  const [count] = useState(next);
  return <div style={{ paddingLeft: count * 10 }}>Counter {count}</div>;
}
`,
  "page.tsx": `import { useEffect } from "react";
export default function Page() {
  useEffect(() => document.body.classList.add("dense"), []);
  return <div>Page</div>;
}
`,
  "global.tsx": `import { useEffect } from "react";
import { note } from "./note";
export default function Global() {
  useEffect(() => note(window), []);
  return <div>Global</div>;
}
`,
  "note.ts": `export function note(target: object) {
  Reflect.set(target, "noted", true);
}
`,
  "witness.tsx": `import "./witness.css";
export default function Witness() {
  return (
    <div className="witness">
      {"patched" in window ? "patched" : "clean"} {"noted" in window ? "noted" : "clean"}
    </div>
  );
}
`,
  "witness.css": ".witness { width: 100px } .dense .witness { width: 200px }",
};
function addScreens(studio: Studio) {
  const folder = dirname(studio.file);
  for (const [name, text] of Object.entries(FILES))
    writeFileSync(resolve(folder, name), text);
  return folder.slice(resolve(".").length + 1);
}
async function show(studio: Studio, path: string, text?: string) {
  const { page } = studio;
  const ok = await page.evaluate(
    async (path) =>
      (
        await fetch("/__nox/screens", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path }),
        })
      ).ok,
    path,
  );
  expect(ok).toBe(true);
  await expect(page.locator(".save-state")).toHaveText(
    `Saved to ${path.split("/").at(-1)}`,
  );
  await studio.loaded();
  if (text) await expect(studio.screen().locator("body")).toContainText(text);
}
/** Marks the document in the frame. A new one does not have it. */
const mark = (studio: Studio) =>
  studio
    .screen()
    .locator("html")
    .evaluate(() => {
      Object.defineProperty(document, "kept", { value: true });
    });
const isKept = (studio: Studio) =>
  studio
    .screen()
    .locator("html")
    .evaluate(() => "kept" in document);
const bodyStyle = (page: Page) =>
  page.frameLocator('.art[data-active="true"] iframe').locator(".box");

test("style sheets are in the order of a page that loads anew", async ({
  studio,
  page,
}) => {
  const folder = addScreens(studio);
  await show(studio, `${folder}/first.tsx`, "First");
  await expect(bodyStyle(page)).toHaveCSS("color", "rgb(2, 2, 2)");
  await mark(studio);
  await show(studio, `${folder}/second.tsx`, "Second");
  await expect(bodyStyle(page)).toHaveCSS("color", "rgb(1, 1, 1)");
  await show(studio, `${folder}/first.tsx`, "First");
  await expect(bodyStyle(page)).toHaveCSS("color", "rgb(2, 2, 2)");
  // Such screens need no new document.
  expect(await isKept(studio)).toBe(true);
  await expectFreshLooks(studio);
  await show(studio, `${folder}/second.tsx`, "Second");
  await expectFreshLooks(studio);
});

test("nothing of a screen reaches the next one", async ({ studio }) => {
  const folder = addScreens(studio);
  for (const [name, text] of [
    ["module", "Module"],
    ["page", "Page"],
    ["global", "Global"],
  ]) {
    await show(studio, `${folder}/${name}.tsx`, text);
    await show(studio, `${folder}/witness.tsx`, "clean clean");
    await expect(studio.screen().locator(".witness")).toHaveCSS(
      "width",
      "100px",
    );
  }
  await expectFreshLooks(studio);
  // What a module keeps for itself starts over as well.
  await show(studio, `${folder}/counter.tsx`, "Counter 1");
  await show(studio, `${folder}/witness.tsx`, "clean clean");
  await show(studio, `${folder}/counter.tsx`, "Counter 1");
  await expectFreshLooks(studio);
});

test("a screen can be edited after a new document took its place", async ({
  studio,
}) => {
  const folder = addScreens(studio);
  await show(studio, `${folder}/module.tsx`, "Module");
  await mark(studio);
  const file = studio.file.slice(resolve(".").length + 1);
  await show(studio, file, "Designer");
  expect(await isKept(studio)).toBe(false);
  await studio.selectLayer(0);
  await studio.field("gap").fill("30");
  await studio.field("gap").press("Enter");
  await expect(studio.node(0)).toHaveCSS("row-gap", "30px");
  await expect.poll(studio.read).toContain("gap={30}");
  await expectFreshLooks(studio);
});

test("the examples look the same after another one", async ({ studio }) => {
  test.slow();
  const from = resolve("apps/studio/fixtures");
  const folder = addScreens(studio);
  const names = ["detail", "gallery", "search-list", "settings"];
  for (const name of names)
    cpSync(`${from}/${name}.tsx`, resolve(folder, `${name}.tsx`));
  await show(studio, `${folder}/first.tsx`, "First");
  await mark(studio);
  for (const name of [...names, ...[...names].reverse()])
    await show(studio, `${folder}/${name}.tsx`);
  expect(await isKept(studio)).toBe(true);
  for (const [index, name] of names.entries()) {
    await show(studio, `${folder}/${names.at(index - 1)}.tsx`);
    await show(studio, `${folder}/${name}.tsx`);
    await expectFreshLooks(studio);
  }
});
