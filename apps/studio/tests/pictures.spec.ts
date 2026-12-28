import type { Page } from "@playwright/test";
import { resolve } from "node:path";
import {
  blue,
  green,
  outsideAgent,
  red,
  type OutsideAgent,
  type Seen,
} from "./pictures";
import { expect, test as base } from "./studio";

// Every rule turns a red box into a green one below 600 pixels, and `below` stacks its boxes.
const source = `import { Box, Stack } from "@lesomnus/nox";
import { useEffect, useState } from "react";
import { Badge } from "./badge";

const css = \`
.media, .container { width: 100px; height: 40px; background: #f00 }
.around { container-type: inline-size }
@media (max-width: 599px) { .media { background: #0f0 } }
@container (max-width: 599px) { .container { background: #0f0 } }
\`;
function Script() {
  const [width, setWidth] = useState(innerWidth);
  useEffect(() => {
    const measure = () => setWidth(innerWidth);
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, []);
  return (
    <div
      style={{ width: 100, height: 40, background: width < 600 ? "#0f0" : "#f00" }}
    />
  );
}

export default function Screen() {
  return (
    <Stack>
      <style>{css}</style>
      <div className="media" />
      <div className="around">
        <div className="container" />
      </div>
      <Script />
      <Stack direction="row" below={{ width: 600, direction: "column" }}>
        <Box width={100} height={40} background="#ff0000" />
        <Box width={100} height={40} background="#0000ff" />
      </Stack>
      <Badge />
    </Stack>
  );
}
`;
const badge = `import { Box } from "@lesomnus/nox";

export function Badge() {
  return <Box width={100} height={40} background="#ff0000" />;
}
`;
const test = base.extend<{ outside: OutsideAgent }>({
  outside: async ({ studio, page }, use) => {
    const agent = await outsideAgent(page, {
      command: process.execPath,
      args: [resolve("apps/studio/agent/mcp.mjs")],
      env: { NOX_STUDIO_STATE_DIR: resolve(studio.file, "../state") },
    });
    await use(agent);
    await agent.close();
  },
});
test.use({ source, files: { "badge.tsx": badge } });

const frameWidth = (page: Page, value: string) =>
  page
    .getByRole("radiogroup", { name: "Frame width" })
    .first()
    .getByRole("radio", { name: value, exact: true })
    .click();
const isNarrow = async (seen: Seen) => {
  for (const y of [20, 60, 100]) expect(await seen.at(50, y)).toBe(green);
  expect(await seen.at(50, 140)).toBe(red);
  expect(await seen.at(50, 180)).toBe(blue);
};
const isWide = async (seen: Seen) => {
  for (const y of [20, 60, 100, 140]) expect(await seen.at(50, y)).toBe(red);
  expect(await seen.at(150, 140)).toBe(blue);
};

test("a picture has the layout of its width, whatever the canvas shows", async ({
  studio,
  page,
  outside,
}) => {
  await studio.selectLayer(0);
  await frameWidth(page, "960");
  await studio.loaded();
  await outside.ask("Look at it");
  // Nothing on the canvas moves meanwhile.
  await page.evaluate(() => {
    const art = document.querySelector(".art")!;
    const sizes = new Set<string>();
    Object.assign(window, { sizes });
    const note = () => {
      const { width, height } = art.getBoundingClientRect();
      sizes.add(`${width} ${height}`);
      requestAnimationFrame(note);
    };
    note();
  });
  const narrow = await outside.look({ width: 320 });
  expect(narrow).toMatchObject({ frame: 320, shows_your_draft: true });
  await isNarrow(narrow);
  await isNarrow(await outside.look({ width: 599 }));
  await isWide(await outside.look({ width: 600 }));
  await isWide(await outside.look());
  await isNarrow(await outside.look({ width: 320 }));
  expect(
    await page.evaluate(
      () => (window as unknown as { sizes: Set<string> }).sizes.size,
    ),
  ).toBe(1);

  await frameWidth(page, "320");
  await studio.loaded();
  await isNarrow(await outside.look());
  await isWide(await outside.look({ width: 960 }));
});

test("a picture tells that the person has used the app", async ({
  studio,
  page,
  outside,
}) => {
  await studio.selectLayer(0);
  await outside.ask("Look at it");
  expect(await outside.look()).not.toHaveProperty("note");
  await page.keyboard.press("p");
  await page.keyboard.press("Control+e");
  expect((await outside.look()).note).toContain("can be theirs");
  // Nobody was in the frame for other widths.
  expect(await outside.look({ width: 333 })).not.toHaveProperty("note");
});

test("a picture has every file of the draft in its latest version", async ({
  studio,
  page,
  outside,
}) => {
  await studio.selectLayer(0);
  await frameWidth(page, "960");
  await studio.loaded();
  const screen = await outside.ask("Make the badge blue");
  const path = screen.replace("profile.tsx", "badge.tsx");
  const allowed = outside.use("studio_request_scope", {
    reason: "The badge has a file of its own.",
    targets: [{ path }],
  });
  await studio.button("Allow").click();
  await allowed;
  // The browser gets the module late, long after everybody else knows of the change.
  await page.route(/badge\.tsx\?.*t=/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  const paint = (color: string) =>
    outside.edit(path, (id) => [
      { type: "set", id: id("Box"), name: "background", value: color },
    ]);
  await paint("#0000ff");
  let seen = await outside.look();
  expect(seen.shows_your_draft).toBe(true);
  expect(await seen.at(50, 180)).toBe(blue);
  await paint("#00ff00");
  seen = await outside.look({ width: 800 });
  expect(seen.shows_your_draft).toBe(true);
  expect(await seen.at(50, 180)).toBe(green);
});

test("a picture names the classes of the draft that have no CSS", async ({
  studio,
  outside,
}) => {
  await studio.selectLayer(1);
  const path = await outside.ask("Another class");
  await outside.edit(path, (id) => [
    {
      type: "set",
      id: id("div"),
      name: "className",
      value: "media container lost",
    },
  ]);
  const seen = await outside.look();
  expect(seen).toMatchObject({
    shows_your_draft: true,
    classes_without_css: ["lost"],
  });
});

test.describe("of something wide", () => {
  test.use({
    source: `import { Box, Stack, Text } from "@lesomnus/nox";

export default function Screen() {
  return (
    <Stack>
      <Box width={300} height={40} background="#ff0000" />
      <Stack direction="row">
        <Box width={250} height={40} shrink={0} background="#ff0000" />
        <Box width={250} height={40} shrink={0} background="#0000ff" />
        <Box width={250} height={40} shrink={0} background="#ff0000" />
      </Stack>
      <Text style={{ whiteSpace: "nowrap" }}>
        One long line that does not wrap, so it needs far more than a phone has
      </Text>
      <div style={{ overflowX: "auto" }}>
        <Box width={700} height={40} background="#0000ff" />
      </div>
      <div style={{ position: "absolute", left: "100%", width: 200 }}>Later</div>
    </Stack>
  );
}
`,
  });
  test("a picture tells what is cut off at the right", async ({
    studio,
    page,
    outside,
  }) => {
    await studio.selectLayer(0);
    await frameWidth(page, "960");
    await studio.loaded();
    const path = await outside.ask("Look at it on a phone");
    const { layers } = await outside.use("studio_read", {
      path,
      include: ["layers"],
    });
    const ids = (name: string): string[] =>
      layers
        .filter((l: { name: string }) => l.name === name)
        .map((l: { id: string }) => l.id);
    const [, , second, third] = ids("Box");
    const [text] = ids("Text");
    expect((await outside.look()).cut_off_right).toBeUndefined();
    const narrow = await outside.look({ width: 320 });
    expect(narrow.cut_off_right).toEqual([second, third, text]);
    const one = await outside.look({ width: 320, node: second });
    expect(one.cut_off_right).toEqual([second]);
    const fits = await outside.look({ width: 320, node: ids("Box")[0] });
    expect(fits.cut_off_right).toBeUndefined();
  });
});

test.describe("of something narrow", () => {
  test.use({
    source: `import { Box, Stack, Text } from "@lesomnus/nox";

export default function Screen() {
  return (
    <Stack>
      <Box width={300} style={{ overflowWrap: "anywhere" }}>
        <Text>Internationalization</Text>
      </Box>
      <Box width={90} style={{ overflowWrap: "anywhere" }}>
        <Text>\u53ef\u4ee5\u5728\u4efb\u4f55\u5730\u65b9\u6362\u884c\u7684\u6587\u5b57</Text>
        <Text>Two short words here</Text>
      </Box>
      <Box width={200} height={40}>
        <Box width={100} height={20} />
      </Box>
      <Box width={200} height={40} style={{ position: "relative" }}>
        <Box width={20} height={20} style={{ position: "absolute", right: -10 }} />
      </Box>
      <Box width={200} height={40} style={{ overflow: "hidden" }}>
        <Box width={300} height={20} />
      </Box>
    </Stack>
  );
}
`,
  });
  test("an edit tells what it broke, without a picture", async ({
    studio,
    outside,
  }) => {
    await studio.selectLayer(0);
    const path = await outside.ask("Make it narrower");
    const { layers } = await outside.use("studio_read", {
      path,
      include: ["layers"],
    });
    const ids = (name: string): string[] =>
      layers
        .filter((l: { name: string }) => l.name === name)
        .map((l: { id: string }) => l.id);
    const [word] = ids("Text");
    const inner = ids("Box")[3];
    const before = await outside.look();
    expect(before).not.toHaveProperty("broken_words");
    expect(before).not.toHaveProperty("past_their_parent");

    const set = (index: number, value: number) =>
      outside.edit(path, (id) => [
        { type: "set", id: id("Box", index), name: "width", value },
      ]);
    const narrow = await set(0, 80);
    expect(narrow.layout_problems.broken_words).toEqual([word]);
    expect(narrow.layout_problems.frame).toBeGreaterThan(160);
    const wide = await set(3, 260);
    // What was there before is not told again.
    expect(wide.layout_problems).toEqual({
      past_their_parent: [inner],
      frame: narrow.layout_problems.frame,
    });
    expect((await set(3, 120)).layout_problems).toBeUndefined();
    expect(await outside.look()).toMatchObject({ broken_words: [word] });
  });
});

test.describe("of something closed", () => {
  test.use({
    source: `import { Box, Dialog, Stack, ValueMenu } from "@lesomnus/nox";
import { useState } from "react";

export default function Screen() {
  const [open, setOpen] = useState(false);
  return (
    <Stack>
      <Box width={100} height={40} background="#ff0000" />
      <ValueMenu
        label="Color"
        value="a"
        options={[{ value: "a", label: "A" }, { value: "b", label: "B" }]}
        onChange={() => {}}
      />
      <Dialog open={open} onClose={() => setOpen(false)} aria-label="Colors">
        <Box width={200} height={200} background="#0000ff" />
      </Dialog>
    </Stack>
  );
}
`,
  });
  test("a picture opens a dialog, and nobody else sees that", async ({
    studio,
    page,
    outside,
  }) => {
    await studio.selectLayer(0);
    await studio.loaded();
    const path = await outside.ask("Look at the dialog");
    const { layers } = await outside.use("studio_read", {
      path,
      include: ["layers"],
    });
    const id = (name: string, index = 0): string =>
      layers.filter((l: { name: string }) => l.name === name)[index].id;
    // Whether it was ever there on the canvas.
    const body = studio.screen().locator("body");
    await body.evaluate((node: HTMLElement) => {
      const seen = () => node.querySelector("dialog") && (node.title = "seen");
      new MutationObserver(seen).observe(node, {
        childList: true,
        subtree: true,
      });
    });
    const closed = await outside.look();
    expect(await closed.at(50, 20)).toBe(red);
    const middle = async (seen: Seen) =>
      seen.at(Math.round(seen.width / 2), Math.round(seen.height / 2));
    expect(await middle(closed)).not.toBe(blue);

    // The dialog itself, something inside of it, and something inside of it alone.
    const open = await outside.look({ show: id("Dialog") });
    expect(open.width).toBe(closed.width);
    expect(await middle(open)).toBe(blue);
    expect(await middle(await outside.look({ show: id("Box", 1) }))).toBe(blue);
    const box = await outside.look({ node: id("Box", 1), width: 320 });
    expect(await middle(box)).toBe(blue);
    expect(box.width).toBeLessThan(open.width);
    // It is closed again, here and there.
    expect(await middle(await outside.look())).not.toBe(blue);
    expect(await middle(await outside.look({ width: 321 }))).not.toBe(blue);
    expect(await body.getAttribute("title")).toBeNull();

    const menu = await outside.look({ show: id("ValueMenu") });
    const before = await outside.look();
    expect(menu.height).toBeGreaterThanOrEqual(before.height);
    const refused = await outside.refused("studio_screenshot", {
      show: id("Box"),
    });
    expect(refused).toContain("is not something that opens");
    await expect(page.locator(".holder-banner")).toBeVisible();
  });
});
