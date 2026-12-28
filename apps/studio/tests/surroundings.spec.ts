import { rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { board } from "./board";
import { expect, profile, Studio, test } from "./studio";

test.describe.configure({ timeout: 120_000 });
const status = (studio: Studio) =>
  studio.page.locator(".studio-status").getByRole("status");

test("the frame stays in view when it gets another width", async ({
  studio,
  page,
}) => {
  await page.keyboard.press("Control+0");
  const seen = async () => {
    const pane = (await page.locator(".viewport").boundingBox())!;
    const art = (await page.locator(".art").boundingBox())!;
    const edge = (await page.locator(".frame-edge").boundingBox())!;
    return art.x >= pane.x && edge.x + edge.width <= pane.x + pane.width;
  };
  const width = page.getByRole("radiogroup", { name: "Frame width" }).first();
  for (const value of ["960", "320", "960"]) {
    await width.getByRole("radio", { name: value, exact: true }).click();
    await expect(page.locator(".frame-size")).toContainText(value);
    await expect.poll(seen).toBe(true);
  }
  // A wide frame makes the canvas smaller only for as long as it needs that.
  const zoom = page.locator(".zoom");
  await expect(zoom).not.toHaveText("100%");
  await width.getByRole("radio", { name: "320", exact: true }).click();
  await expect(zoom).toHaveText("100%");
  await width.getByRole("radio", { name: "960", exact: true }).click();
  // Panels that take space away.
  await page.keyboard.press("Control+j");
  await expect.poll(seen).toBe(true);
});

test("only the keyboard shows where the focus is on the canvas", async ({
  studio,
  page,
}) => {
  const canvas = page.locator(".viewport");
  const ring = () =>
    canvas.evaluate((node) => getComputedStyle(node, "::after").boxShadow);
  const edge = page.locator(".frame-edge");
  const outline = () =>
    edge.evaluate((node) => getComputedStyle(node, "::after").outlineStyle);
  await studio.click(studio.node(0));
  await expect(canvas).toBeFocused();
  expect(await ring()).toBe("none");
  await edge.click();
  expect(await outline()).toBe("none");
  await canvas.focus();
  await page.getByRole("button", { name: "Compare widths" }).focus();
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press("Tab");
    if (await canvas.evaluate((node) => node === document.activeElement)) break;
  }
  await expect(canvas).toBeFocused();
  expect(await ring()).not.toBe("none");
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press("Tab");
    if (await edge.evaluate((node) => node === document.activeElement)) break;
  }
  await expect(edge).toBeFocused();
  expect(await outline()).toBe("solid");
});

test("Studio and the screen have a theme each", async ({ studio, page }) => {
  const own = page.locator("html");
  const screen = studio.screen().locator("html");
  const choose = async (group: string, name: string) => {
    await studio.button("Theme").click();
    await page
      .getByRole("group", { name: group })
      .getByRole("menuitemcheckbox", { name })
      .click();
  };
  await choose("Studio theme", "Light");
  await expect(own).toHaveAttribute("data-ui-theme", "light");
  await expect(screen).toHaveAttribute("data-ui-theme", "light");
  await choose("Screen theme", "Dark");
  await expect(screen).toHaveAttribute("data-ui-theme", "dark");
  await expect(own).toHaveAttribute("data-ui-theme", "light");
  await page.waitForTimeout(300);
  await page.reload();
  await expect(screen).toHaveAttribute("data-ui-theme", "dark");
  await choose("Screen theme", "Automatic");
  await expect(screen).toHaveAttribute("data-ui-theme", "light");
  expect(studio.read()).toBe(profile);
});

test("a message about another window ends when that is done", async ({
  browser,
  studio,
  page,
}) => {
  const context = await browser.newContext();
  const second = await context.newPage();
  await second.goto(studio.url);
  const other = new Studio(second, studio.url, studio.file);
  await expect(other.layers().first()).toBeVisible({ timeout: 20000 });
  await other.loaded();
  await other.selectLayer(0);
  await other.dragBy(other.button("Resize right"), 30, 0);
  await expect(page.locator(".save-state")).toContainText("is changing");
  await studio.selectLayer(1);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Delete");
  await expect(status(studio)).toContainText("is editing this file");
  await expect(status(studio)).toContainText("waits until that is done");
  await second.keyboard.press("Escape");
  await second.mouse.up();
  await expect(status(studio)).toHaveText("", { timeout: 2000 });
  await context.close();
});

test("a new file is in the menu without loading the page again", async ({
  studio,
  page,
}) => {
  const file = resolve(dirname(studio.file), "../fixtures/.new-one.tsx");
  const added = file.replace(".new-one", "new-one");
  const menu = page.getByRole("combobox", { name: "Screen", exact: true });
  await expect(menu).toBeVisible();
  try {
    writeFileSync(added, profile);
    await menu.click();
    await expect(page.getByRole("option", { name: "new-one" })).toBeVisible();
  } finally {
    rmSync(added, { force: true });
  }
});

test.describe("one issue", () => {
  test.use({
    source: `import { Box, Stack, Text } from "@lesomnus/nox";
export default () => <Stack><Text>Alone</Text></Stack>;`,
  });
  test("is not called issues", async ({ studio, page }) => {
    const issues = page.locator(".docked").getByRole("button", {
      name: /Issue/,
    });
    await expect(issues).toHaveText("1Issue");
    expect(studio.read()).toContain("Alone");
  });
});

test.describe("an app whose page is always light", () => {
  const css = "body { background: #ffffff; color: #1d2433; }\n";
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";
import "./app.css";

export default function Screen() {
  return (
    <Stack gap={8}>
      <Text>Readable</Text>
    </Stack>
  );
}
`,
    files: { "app.css": css },
  });
  test("has light components until somebody chooses", async ({
    studio,
    page,
  }) => {
    const screen = studio.screen().locator("html");
    await expect(page.locator("html")).toHaveAttribute("data-ui-theme", "dark");
    await expect(screen).toHaveAttribute("data-ui-theme", "light");
    const choose = async (name: string) => {
      await studio.button("Theme").click();
      await page
        .getByRole("group", { name: "Screen theme" })
        .getByRole("menuitemcheckbox", { name })
        .click();
    };
    await choose("Dark");
    await expect(screen).toHaveAttribute("data-ui-theme", "dark");
    await choose("Automatic");
    await expect(screen).toHaveAttribute("data-ui-theme", "light");
    // An app that follows the theme does so again.
    const css = resolve(dirname(studio.file), "app.css");
    writeFileSync(css, "body { background: var(--ui-shade-16); }\n");
    await expect(screen).toHaveAttribute("data-ui-theme", "dark");
  });
});

test.describe("several messages at once", () => {
  const several = `import { Button, Dialog, DialogBody, Stack, Text } from "@lesomnus/nox";

export default function Screen() {
  return (
    <Stack gap={8}>
      <Text>On the screen</Text>
      <Dialog open={false} onClose={() => {}} aria-label="Ask">
        <DialogBody>
          <Button type="button">Inside</Button>
        </DialogBody>
      </Dialog>
    </Stack>
  );
}
`;
  test.use({ source: several, viewport: { width: 1000, height: 560 } });
  test("stand below each other, and every button can be reached", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(0);
    await studio.field("gap").fill("12");
    await studio.field("gap").press("Enter");
    await studio.saved(several.replace("gap={8}", "gap={12}"));
    studio.write(several.replace("</Stack>", "<Stack>"));
    const top = page.locator(".canvas-top");
    await expect(top.getByRole("alert")).toContainText("syntax error");
    await page.keyboard.press("Control+z");
    await expect(
      top.getByRole("status", { name: "Undo and redo" }),
    ).toContainText("cannot be undone");
    await studio.layers().filter({ hasText: "Inside" }).last().click();
    await expect(
      top.getByRole("status", { name: "Not on the canvas" }),
    ).toBeVisible();
    const buttons = await top.getByRole("button").all();
    expect(buttons.length).toBeGreaterThan(2);
    for (const button of buttons) await button.click({ trial: true });
    const boxes = await top.evaluate((node) =>
      [...node.children].map((c) => {
        const { top, bottom } = c.getBoundingClientRect();
        return [top, bottom];
      }),
    );
    for (const [i, [top]] of boxes.entries())
      if (i) expect(top).toBeGreaterThanOrEqual(boxes[i - 1][1]);
  });
});
