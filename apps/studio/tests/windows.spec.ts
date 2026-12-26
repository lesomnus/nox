import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { board } from "./board";
import { expect, test, type Studio } from "./studio";

// Every window has a screen of its own. Two of them need a while to load on a busy machine.
test.describe.configure({ timeout: 180_000 });
test.use({ source: board() });

const card = `import { Stack, Text } from "@lesomnus/nox";

export default function Card() {
  return (
    <Stack gap={8}>
      <Text>First of the card</Text>
      <Text>Second of the card</Text>
    </Stack>
  );
}
`;
/** Puts a file next to the screen of the test. */
function beside(studio: Studio, name: string, text: string) {
  const path = resolve(dirname(studio.file), name);
  writeFileSync(path, text);
  return path;
}
async function open({ page }: Studio, path: string) {
  await page.keyboard.press("Control+o");
  const find = page.getByRole("combobox", { name: "Find a file" });
  await find.fill(path.slice(resolve(".").length + 1));
  await find.press("Enter");
  await shows(page, path);
}
const shows = (page: Studio["page"], path: string) =>
  expect(page.locator(".save-state")).toContainText(path.split("/").at(-1)!, {
    timeout: 20_000,
  });

test("a window stays where it is while another one opens a screen", async ({
  studio,
  page,
}) => {
  const second = beside(studio, "card.tsx", card);
  const other = await studio.another();
  // The window has selected a text there before, and is typing in its first screen now.
  await open(studio, second);
  await studio.selectLayer(1);
  await open(studio, studio.file);
  await studio.selectLayer(0);
  await studio.field("gap").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("37");
  await open(other, second);
  await expect(other.screen().getByText("First of the card")).toBeVisible();
  await page.waitForTimeout(1000);
  await shows(page, studio.file);
  await expect(studio.field("gap")).toBeFocused();
  await expect(studio.field("gap")).toHaveValue("37");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("t");
  await expect(studio.field("gap")).toHaveValue(/^3/);
  await page.keyboard.press("Escape");
  expect(readFileSync(second, "utf8")).toBe(card);
  expect(studio.read()).toBe(board());
  await expect(page.getByRole("alert")).toHaveCount(0);

  // A drag goes on as well.
  await studio.selectLayer(5);
  await studio.dragBy(studio.button("Resize right"), -40, 0);
  await open(other, studio.file);
  await open(other, second);
  await page.mouse.up();
  await expect.poll(studio.read).toMatch(/<Box [^>]*width=\{/);
  await other.page.context().close();
});

test("windows edit different screens, also if one is a part of the other", async ({
  studio,
  page,
}) => {
  const part = beside(studio, "card.tsx", card);
  const whole = beside(
    studio,
    "page.tsx",
    `import { Stack, Text } from "@lesomnus/nox";
import Card from "./card";

export default function Page() {
  return (
    <Stack gap={20}>
      <Text>Above</Text>
      <Card />
    </Stack>
  );
}
`,
  );
  await open(studio, whole);
  const other = await studio.another();
  await shows(other.page, whole);
  await open(other, part);
  await expect(studio.layers()).toHaveCount(3);
  await expect(other.layers()).toHaveCount(3);

  // The page has the marks of its own layers only.
  const marks = studio.screen().locator("[data-nox-node]");
  await expect(studio.screen().getByText("First of the card")).toBeVisible();
  await expect(studio.node(1)).toHaveText("Above");
  await expect(marks).toHaveCount(2);

  await other.selectLayer(0);
  await other.field("gap").fill("33");
  await other.field("gap").press("Enter");
  await expect
    .poll(() => readFileSync(part, "utf8"))
    .toBe(card.replace("{8}", "{33}"));
  await expect(other.node(0)).toHaveCSS("row-gap", "33px");
  // The other window shows it too, without loading its page or its frame again.
  await expect(
    studio.screen().getByText("First of the card").locator(".."),
  ).toHaveCSS("row-gap", "33px");
  await studio.selectLayer(0);
  await studio.field("gap").fill("44");
  await studio.field("gap").press("Enter");
  await expect.poll(() => readFileSync(whole, "utf8")).toContain("gap={44}");
  await expect(studio.node(0)).toHaveCSS("row-gap", "44px");
  await expect(other.node(0)).toHaveCSS("row-gap", "33px");

  // A reload keeps the screen of each, and a new window starts with the last one.
  await page.reload();
  await other.page.reload();
  await shows(page, whole);
  await shows(other.page, part);
  await studio.loaded();
  await expect(studio.screen().getByText("Above")).toBeVisible();
  await expect(other.screen().getByText("Above")).toHaveCount(0);
  await other.page.context().close();
});

test("a screen that opens while somebody types gets none of it", async ({
  studio,
  page,
}) => {
  const second = beside(studio, "card.tsx", card);
  await open(studio, second);
  await studio.selectLayer(1);
  await open(studio, studio.file);
  await studio.selectLayer(0);
  // The dev server takes its time.
  await page.route("**/__nox/screens", async (route) => {
    if (route.request().method() === "POST")
      await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue();
  });
  await page
    .getByRole("list", { name: "Open screens" })
    .getByRole("button", { name: "card", exact: true })
    .click();
  await studio.field("gap").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("37");
  await shows(page, second);
  await expect(page.getByRole("alert")).toContainText(
    "while you typed “37” in Gap. It was not saved to",
  );
  for (const key of ["Backspace", "Delete", "t", "Control+d"])
    await page.keyboard.press(key);
  await expect(page.locator(".studio-status")).toContainText(
    "The field you typed in is gone",
  );
  await page.waitForTimeout(1000);
  expect(readFileSync(second, "utf8")).toBe(card);
  expect(studio.read()).toBe(board());

  // The next press of the pointer is about this screen.
  await studio.selectLayer(1);
  await page.keyboard.press("Delete");
  await expect
    .poll(() => readFileSync(second, "utf8"))
    .not.toContain("First of the card");
});

test("a page that loads again while somebody types gets none of it", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  await studio.field("gap").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("37");
  await page.reload();
  await studio.loaded();
  // The selection is still there, and Backspace would delete it.
  await expect(studio.layers().nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Delete");
  await page.waitForTimeout(1000);
  expect(studio.read()).toBe(board());
});

test("keys work right after a file was opened by name", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  await studio.field("gap").fill("14");
  await studio.field("gap").press("Enter");
  await expect.poll(studio.read).toContain("gap={14}");
  await open(studio, beside(studio, "card.tsx", card));
  await open(studio, studio.file);
  await studio.loaded();
  await expect(page.getByRole("region", { name: "Canvas" })).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect.poll(studio.read).toBe(board());
});
