import type { Page } from "@playwright/test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { expect, test, type Studio } from "./studio";

const nothing = "export default function Empty() {\n  return null;\n}\n";
const shown = (jsx: string, names: string) =>
  `import { ${names} } from "@lesomnus/nox";\n\n` +
  nothing.replace("null", jsx);
const card = (page: Page) => page.getByRole("region", { name: "Empty screen" });
const undone = async (studio: Studio, source: string) => {
  await studio.page.keyboard.press("Control+z");
  await studio.saved(source);
  await expect(card(studio.page)).toBeVisible();
};

for (const [name, source] of [
  ["null", nothing],
  ["an empty fragment", nothing.replace("null", "<></>")],
] as const)
  test.describe(`a screen that returns ${name}`, () => {
    test.use({ source });
    test("takes its first component every way there is", async ({
      studio,
      page,
    }) => {
      await expect(card(page)).toBeVisible();
      await page.keyboard.press("t");
      await expect(page.locator(".text-editor, [contenteditable]")).toHaveCount(
        1,
      );
      await page.keyboard.type("Hi");
      await page.keyboard.press("Enter");
      await studio.saved(shown("<Text>Hi</Text>", "Text"));
      await expect(card(page)).toHaveCount(0);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Control+z");
      await undone(studio, source);

      await page.keyboard.press("/");
      await page
        .getByRole("combobox", { name: "Find a component" })
        .fill("Row");
      await page.keyboard.press("Enter");
      await studio.saved(
        shown('<Stack direction="row" align="center" gap="sm" />', "Stack"),
      );
      await undone(studio, source);

      await page.keyboard.press("f");
      const { x, y, width, height } = (await page
        .getByRole("region", { name: "Canvas" })
        .boundingBox())!;
      const [left, top] = [x + width / 2 - 60, y + height / 2 - 40];
      await page.mouse.move(left, top);
      await page.mouse.down();
      await page.mouse.move(left + 120, top + 80, { steps: 4 });
      await page.mouse.up();
      await expect
        .poll(studio.read)
        .toMatch(/return <Stack width=\{\d+\} height=\{\d+\} gap="sm" \/>/);
      await undone(studio, source);

      await page.evaluate(() => {
        const data = new DataTransfer();
        data.setData("text/plain", "<Text>One</Text><Text>Two</Text>");
        document.body.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      await expect.poll(studio.read).toContain("<Text>Two</Text>");
      await expect(card(page)).toHaveCount(0);
      await undone(studio, source);

      await page.getByRole("tab", { name: "Components" }).click();
      await page
        .getByRole("button", { name: "Insert Button", exact: true })
        .dragTo(page.getByRole("region", { name: "Canvas" }));
      await studio.saved(
        shown('<Button type="button">Button</Button>', "Button"),
      );
      await undone(studio, source);
    });
  });

test.describe("the card of an empty screen", () => {
  test.use({ source: nothing });
  test("leaves the names of the frames free", async ({ studio, page }) => {
    const over = async () => {
      const box = (await card(page).locator("> div").boundingBox())!;
      const labels = await page.locator(".frame-title").all();
      const boxes = await Promise.all(labels.map((l) => l.boundingBox()));
      const canvas = (await page
        .getByRole("region", { name: "Canvas" })
        .boundingBox())!;
      const inside =
        box.y >= canvas.y &&
        box.y + box.height <= canvas.y + canvas.height &&
        box.x >= canvas.x &&
        box.x + box.width <= canvas.x + canvas.width;
      const covers = boxes.some(
        (l) =>
          l!.x < box.x + box.width &&
          box.x < l!.x + l!.width &&
          l!.y < box.y + box.height &&
          box.y < l!.y + l!.height,
      );
      return { inside, covers };
    };
    const good = { inside: true, covers: false };
    await expect(card(page)).toBeVisible();
    await expect.poll(over).toEqual(good);
    await studio.button("Compare widths").first().click();
    await expect(page.locator(".frame-title")).toHaveCount(3);
    await expect.poll(over).toEqual(good);
    // Where nothing fits below the frame, it goes above the name.
    await page.getByRole("region", { name: "Canvas" }).hover();
    await page.mouse.wheel(0, -200);
    await expect.poll(over).toEqual(good);
    await studio.resize(1000, 560);
    await page.locator(".viewport").focus();
    await page.keyboard.press("Shift+Digit1");
    await expect.poll(over).toEqual(good);
  });
});

test.describe("a screen with an empty element of HTML", () => {
  test.use({ source: nothing.replace("null", "<main></main>") });
  test("gets a template inside it", async ({ studio, page }) => {
    await card(page).getByRole("button", { name: "Form" }).click();
    await expect.poll(studio.read).toMatch(/<main>\s+<Stack[\s\S]*<\/main>/);
    await expect(studio.screen().getByLabel("Email")).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await expect(card(page)).toBeVisible();
    await card(page)
      .getByRole("button", { name: "Start with a Stack" })
      .click();
    await expect.poll(studio.read).toContain('<Stack gap="md" padding="lg">');
    await expect(
      page.getByRole("button", { name: "Add to empty Stack" }),
    ).toBeVisible();
  });
});

test.describe("a new screen", () => {
  // The page starts again with it.
  test.describe.configure({ timeout: 150_000 });
  const dialog = (page: Page) =>
    page.getByRole("dialog", { name: "New screen" });

  test("is created from a template and opened", async ({ studio, page }) => {
    await page.getByRole("combobox", { name: "Screen" }).click();
    await page.getByRole("option", { name: "New screen…" }).click();
    const name = dialog(page).getByRole("textbox", { name: "Name" });
    await expect(name).toBeFocused();

    await name.fill("profile");
    await name.press("Enter");
    await expect(dialog(page).getByRole("alert")).toContainText(
      "profile.tsx exists already",
    );
    // A path is no name, so it leads nowhere else.
    await name.fill("../order");
    await expect(name).toHaveAccessibleDescription(
      "The file will be order.tsx.",
    );
    await name.fill("order-list");
    const folder = dialog(page).getByLabel("Folder");
    const own = await folder.inputValue();
    await folder.fill("nowhere");
    await name.press("Enter");
    await expect(dialog(page).getByRole("alert")).toContainText(
      "The folder nowhere does not exist.",
    );
    await folder.fill(own);
    await dialog(page).getByRole("radio", { name: "List" }).check();
    await dialog(page).getByRole("button", { name: "Create screen" }).click();

    await expect(page.locator(".save-state")).toContainText("order-list.tsx", {
      timeout: 20_000,
    });
    const file = join(dirname(studio.file), "order-list.tsx");
    const source = readFileSync(file, "utf8");
    expect(source).toContain("export default function OrderList() {");
    await expect(studio.screen().getByRole("heading", { level: 1 })).toHaveText(
      "Projects",
    );
    await expect(studio.screen().getByRole("row")).toHaveCount(4);
  });

  test("is offered where files are opened", async ({ studio, page }) => {
    await expect(studio.layers().first()).toBeVisible();
    await page.keyboard.press("Control+o");
    await page.getByRole("combobox", { name: "Find a file" }).fill("new");
    await page.getByRole("option", { name: "New screen…" }).click();
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    // Until it has faded out, it takes the keys.
    await expect(page.locator("dialog")).toHaveCount(0);
    await page.keyboard.press("Control+Slash");
    const action = page.getByRole("combobox", { name: "Find an action" });
    await action.fill("New screen");
    await page.keyboard.press("Enter");
    await expect(dialog(page)).toBeVisible();
  });

  test("that somebody else made appears without a reload", async ({
    studio,
    page,
  }) => {
    const file = join("apps/studio/fixtures", `made-${process.pid}.tsx`);
    const label = basename(file, ".tsx");
    await expect(studio.layers().first()).toBeVisible();
    const menu = page.getByRole("combobox", { name: "Screen" });
    try {
      await menu.click();
      await expect(page.getByRole("option", { name: label })).toHaveCount(0);
      await page.keyboard.press("Escape");
      writeFileSync(file, nothing);
      await page.mouse.move(400, 400);
      await menu.click();
      await expect(page.getByRole("option", { name: label })).toBeVisible();
    } finally {
      rmSync(file, { force: true });
    }
    expect(existsSync(file)).toBe(false);
  });
});

for (const [name, alert] of [
  ["a text from code", "<Alert>{text}</Alert>"],
  ["a title", '<Alert title="Saved"></Alert>'],
])
  test.describe(`a screen of an element with ${name}`, () => {
    test.use({
      source: `import { Alert } from "@lesomnus/nox";

export default function Note({ text = "All is saved." }: { text?: string }) {
  return ${alert};
}
`,
    });
    test("has something to show", async ({ studio, page }) => {
      await expect(studio.layers()).toHaveCount(1);
      await expect(studio.screen().getByText(/saved/i)).toBeVisible();
      await studio.selectLayer(0);
      await expect(page.getByText("Nothing here yet")).toHaveCount(0);
    });
  });
