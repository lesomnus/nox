import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "vite";

test("edits the TSX in both directions and guards external changes", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const root = resolve("apps/studio");
  const dir = mkdtempSync(resolve(root, ".screen-"));
  const file = resolve(dir, "profile.tsx");
  const original = `import {useState} from "react";
import {Stack, Text, Button} from "@lesomnus/nox";
export default function Profile(){
  const [following,setFollowing]=useState(false);
  const name="Lin Park";
  return <Stack width={420} gap={16} padding={24} background="#232427">
    <Stack direction="row"><Text>{name}</Text></Stack>
    <Button type="button" onClick={() => setFollowing(!following)}>{following ? "Following" : "Follow"}</Button>
  </Stack>;
}`;
  writeFileSync(file, original);
  process.env.NOX_SCREEN = file;
  const server = await createServer({
    configFile: resolve(root, "vite.config.ts"),
    server: { port: 0 },
  });
  try {
    await server.listen();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(5000);
    await page.goto(server.resolvedUrls!.local[0]);
    const choose = async (name: string, value: string) => {
      await page.getByRole("combobox", { name, exact: true }).click();
      await page.getByRole("option", { name: value, exact: true }).click();
    };
    const insert = async (name: string) => {
      await page.getByRole("button", { name: "Insert component" }).click();
      await page.getByRole("menuitem", { name, exact: true }).click();
    };
    const gap = page.getByRole("spinbutton", { name: "gap", exact: true });
    const card = page.locator(".art > div");
    const read = () => readFileSync(file, "utf8");
    await expect(gap).toHaveValue("16", { timeout: 12000 });
    await page.screenshot({ path: info.outputPath("studio.png") });
    await gap.fill("12");
    await expect(card).toHaveCSS("gap", "12px");
    expect(read()).toBe(original);
    await gap.press("Escape");
    await expect(card).toHaveCSS("gap", "16px");
    await gap.fill("12");
    await gap.press("Enter");
    const edited = original.replace("gap={16}", "gap={12}");
    await expect.poll(read).toBe(edited);
    await expect(card).toHaveCSS("gap", "12px");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(gap).toHaveValue("16");
    expect(read()).toBe(original);
    await page.getByRole("button", { name: "Redo" }).click();
    await expect(gap).toHaveValue("12");
    await gap.fill("26");
    const external = original.replace("gap={16}", "gap={20}");
    writeFileSync(file, external);
    await expect(page.locator(".source pre")).toContainText("gap={20}");
    await gap.press("Enter");
    await expect(page.getByRole("alert")).toContainText("Source changed");
    expect(read()).toBe(external);
    await expect(gap).toHaveValue("20");
    await expect(card).toHaveCSS("gap", "20px");
    const handle = page.getByRole("button", { name: "Resize width" });
    const bounds = (await handle.boundingBox())!;
    await page.mouse.move(bounds.x + 8, bounds.y + 16);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 28, bounds.y + 16, { steps: 5 });
    expect(read()).toBe(external);
    await page.mouse.up();
    await expect(card).toHaveCSS("width", "460px");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(card).toHaveCSS("width", "420px");
    expect(read()).toBe(external);
    await choose("gap unit", "sm");
    await expect(card).toHaveCSS("gap", "8px");
    await choose("gap unit", "px");
    await gap.fill("14");
    await gap.press("Enter");
    await expect(card).toHaveCSS("gap", "14px");
    await page.getByRole("checkbox", { name: "wrap" }).click();
    await expect(card).toHaveCSS("flex-wrap", "wrap");
    await page.getByText("Lin Park", { exact: true }).click();
    await expect(page.locator(".selected")).toContainText("Text");
    await page.getByRole("radio", { name: "Preview" }).check();
    await expect(page.locator(".outline")).toHaveCount(0);
    await page.getByRole("button", { name: "Follow", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Following", exact: true }),
    ).toBeVisible();
    await page.getByRole("radio", { name: "Design" }).check();
    const layers = page.locator(".layer-list [aria-pressed]");
    await layers.first().click();
    await insert("Text");
    await expect(card.getByText("Text", { exact: true })).toBeVisible();
    await layers.last().click();
    await page.getByLabel("content", { exact: true }).fill("New line");
    await page.getByLabel("content", { exact: true }).press("Enter");
    await expect(card.getByText("New line")).toBeVisible();
    const pointAt = async (index: number) => {
      const box = (await layers.nth(index).boundingBox())!;
      await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 6 });
      await page.mouse.move(box.x + 41, box.y + box.height / 2);
    };
    const list = page.locator(".layer-list");
    const saved = () => expect(list).toHaveAttribute("data-staged", "false");
    const slot = page.locator(".layer-slot[data-drop]");
    const rowHeight = (await layers.last().boundingBox())!.height;
    const initialY = (await layers.nth(1).boundingBox())!.y;
    await layers.last().hover();
    await page.mouse.down();
    await pointAt(1);
    await expect(layers.last()).toHaveCSS("opacity", "0.5");
    await expect(slot).toHaveAttribute("data-drop", "before");
    await expect(slot).toHaveCSS("height", rowHeight + "px");
    expect((await layers.nth(1).boundingBox())!.y).toBeCloseTo(
      initialY + rowHeight + 2,
    );
    expect((await slot.boundingBox())!.y).toBeCloseTo(initialY);
    await pointAt(2);
    await expect(page.locator("[data-drop]")).toHaveCount(0);
    await expect
      .poll(async () => (await layers.nth(1).boundingBox())!.y)
      .toBeCloseTo(initialY);
    await pointAt(1);
    await expect(slot).toHaveCSS("height", rowHeight + "px");
    await page.mouse.up();
    await expect(page.locator("[data-drop]")).toHaveCount(0);
    await expect(card.locator(":scope > *").first()).toHaveText("New line");
    await saved();
    await layers.nth(1).hover();
    await page.mouse.down();
    await pointAt(2);
    // The nested Stack ends with a Text layer.
    await expect(slot).toHaveAttribute("data-drop", "after");
    await expect(slot).toHaveCSS("height", rowHeight + "px");
    const lastChild = (await layers.nth(3).boundingBox())!;
    expect((await slot.boundingBox())!.y).toBeCloseTo(
      lastChild.y + lastChild.height + 2,
    );
    const slotBox = (await slot.boundingBox())!;
    await page.mouse.move(slotBox.x + 40, slotBox.y + slotBox.height / 2);
    await page.mouse.up();
    await expect(card.locator(":scope > *").nth(1)).toHaveText("New line");
    await expect(page.locator("[data-drop]")).toHaveCount(0);
    await saved();
    expect(read()).toContain("onClick={() => setFollowing(!following)}");
    expect(read()).not.toContain("data-nox-node");
    await layers.first().click();
    await insert("Layer");
    await expect(card.locator(":scope > *").last()).toHaveCSS(
      "position",
      "relative",
    );
    await page
      .locator(".layer-list")
      .getByRole("button", { name: "Layer", exact: true })
      .click();
    await insert("LayerItem");
    const badge = card.locator(":scope > *").last().locator("div");
    await expect(badge).toHaveCSS("position", "absolute");
    await layers.last().click();
    await choose("anchor", "bottom-right");
    await expect(badge).toHaveCSS("bottom", "0px");
    // Cross just one pixel into the displaced row on the return trip.
    writeFileSync(
      file,
      `import { Stack, Text } from "@lesomnus/nox";
      export default function List(){return <Stack><Text>A</Text><Text>B</Text><Text>C</Text></Stack>}`,
    );
    await expect(card).toHaveText("ABC");
    for (const [from, to, result] of [
      [3, 1, "ACB"],
      [1, 3, "CAB"],
    ] as const) {
      await layers.nth(from).hover();
      await page.mouse.down();
      await pointAt(to);
      await expect(slot).toHaveCSS("height", rowHeight + "px");
      const open = (await slot.boundingBox())!;
      await page.mouse.move(open.x + 40, open.y + open.height / 2);
      const displaced = (await layers.nth(to).boundingBox())!;
      const y =
        from > to ? displaced.y + 1 : displaced.y + displaced.height - 1;
      await page.mouse.move(open.x + 40, y);
      await page.mouse.move(open.x + 41, y);
      await expect
        .poll(async () => (await slot.boundingBox())?.y)
        .toBeCloseTo(open.y + Math.sign(from - to) * (rowHeight + 2));
      await page.mouse.up();
      await expect(card).toHaveText(result);
      await saved();
      await expect(
        page.locator(".layer-slot").filter({ visible: true }),
      ).toHaveCount(0);
    }
    // Hold the write request to prove the UI moves before the file changes.
    const beforeMove = read();
    const request = new Promise<import("@playwright/test").Route>((resolve) => {
      void page.route("**/__nox/edit", (route) => resolve(route), { times: 1 });
    });
    await layers.last().dragTo(layers.nth(1));
    const paused = await request;
    await expect(card).toHaveText("BCA");
    await expect(layers.nth(1)).toContainText("B");
    await expect(layers.nth(1)).toHaveCSS("opacity", "1");
    expect(read()).toBe(beforeMove);
    await paused.fulfill({ status: 409, body: "Source changed" });
    await expect(page.getByRole("alert")).toContainText("Source changed");
    await expect(card).toHaveText("CAB");
    await expect(layers.nth(1)).toContainText("C");
    await saved();
    const responsive = `import { Grid, Text } from "@lesomnus/nox";
    export default function Sample(){return <Grid columns={2} below={{width:480, columns:1}}><Text>A</Text><Text>B</Text></Grid>}`;
    writeFileSync(file, responsive);
    await expect(card).toHaveCSS("display", "grid");
    for (const w of [320, 480, 960]) {
      await card.evaluate((el, width) => {
        el.style.width = width + "px";
      }, w);
      await expect(card).toHaveCSS(
        "grid-template-columns",
        w < 480 ? w + "px" : w / 2 + "px " + w / 2 + "px",
      );
    }
    expect(read()).toBe(responsive);
    expect(errors).toEqual([]);
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
