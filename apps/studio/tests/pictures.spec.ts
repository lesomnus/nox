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
