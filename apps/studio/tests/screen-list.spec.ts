import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { board } from "./board";
import { expect, test, type Studio } from "./studio";

test.describe.configure({ timeout: 180_000 });
test.use({ source: board() });

const small = (name: string) => `import { Stack, Text } from "@lesomnus/nox";

export default function Screen() {
  return (
    <Stack gap={8}>
      <Text>${name}</Text>
    </Stack>
  );
}
`;
function beside(studio: Studio, name: string, text = small(name)) {
  const path = resolve(dirname(studio.file), name);
  writeFileSync(path, text);
  return path;
}
async function open({ page }: Studio, path: string) {
  await page.keyboard.press("Control+o");
  const find = page.getByRole("combobox", { name: "Find a file" });
  await find.fill(path.slice(resolve(".").length + 1));
  await find.press("Enter");
  await shows(page, path.split("/").at(-1)!);
}
const shows = (page: Studio["page"], name: string) =>
  expect(page.locator(".save-state")).toContainText(name, { timeout: 20_000 });
const list = (page: Studio["page"]) =>
  page.getByRole("list", { name: "Open screens" });

test("a long list shows the open screen and is one stop for Tab", async ({
  studio,
  page,
}) => {
  const names = ["a", "b", "c", "d", "e", "f", "g", "h"];
  for (const name of names) await open(studio, beside(studio, `${name}.tsx`));
  const button = (name: string) =>
    list(page).getByRole("button", { name, exact: true });
  await expect(button("h")).toBeInViewport({ ratio: 0.9 });
  await page.reload();
  await studio.loaded();
  await expect(button("h")).toBeInViewport({ ratio: 0.9 });

  await button("h").focus();
  await page.keyboard.press("Home");
  await expect(button("profile")).toBeFocused();
  await expect(button("profile")).toBeInViewport({ ratio: 0.9 });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(button("b")).toBeFocused();
  // This is about the list, and not about the selected layer.
  await page.keyboard.press("Delete");
  await expect(button("b")).toHaveCount(0);
  await expect(button("c")).toBeFocused();
  await page.keyboard.press("Tab");
  expect(
    await list(page).evaluate((ul) => ul.contains(document.activeElement)),
  ).toBe(false);
  await page.keyboard.press("Shift+Tab");
  await expect(button("c")).toBeFocused();
  await page.keyboard.press("Enter");
  await shows(page, "c.tsx");
  expect(studio.read()).toBe(board());
});

test("the list follows a file that gets another name", async ({
  studio,
  page,
}) => {
  const first = beside(studio, "first.tsx");
  await open(studio, first);
  await open(studio, studio.file);
  renameSync(first, resolve(dirname(first), "later.tsx"));
  const items = list(page).getByRole("listitem");
  await expect(items).toHaveText(["profile", "later"], { timeout: 15_000 });
  await list(page).getByRole("button", { name: "later", exact: true }).click();
  await shows(page, "later.tsx");

  // The open one is not left without a word.
  renameSync(
    resolve(dirname(first), "later.tsx"),
    resolve(dirname(first), "last.tsx"),
  );
  await expect(page.locator(".problem-notice")).toContainText(
    "later.tsx was renamed to last.tsx",
    { timeout: 15_000 },
  );
  await studio.button("Open last.tsx").click();
  await shows(page, "last.tsx");
  await expect(items).toHaveText(["profile", "last"], { timeout: 15_000 });
  rmSync(resolve(dirname(first), "last.tsx"));
  await expect(items.nth(1)).toContainText("deleted", { timeout: 15_000 });
});

test("a frame can be loaded again", async ({ studio, page }) => {
  const loud = beside(
    studio,
    "loud.tsx",
    small("Loud").replace(
      "  return (",
      `  document.title = "Loud";
  document.documentElement.style.fontSize = "30px";
  document.body.classList.add("loud");
  return (`,
    ),
  );
  const looks = () =>
    studio
      .screen()
      .locator("html")
      .evaluate((html) => [
        document.title,
        getComputedStyle(html).fontSize,
        document.body.className,
      ]);
  const before = await looks();
  await open(studio, loud);
  await expect.poll(looks).toEqual(["Loud", "30px", "loud"]);
  await open(studio, studio.file);
  await expect(studio.screen().getByText("Alpha")).toBeVisible();
  await expect.poll(looks).toEqual(before);

  // What the app changed by itself, without the screen as the reason.
  await studio
    .screen()
    .locator("html")
    .evaluate((html) => {
      document.title = "Changed";
      html.dataset.page = "first";
    });
  await page.keyboard.press("Control+/");
  await page.keyboard.type("Reload frame");
  await page.keyboard.press("Enter");
  // Nothing can be read from the page while another one takes its place.
  const html = studio.screen().locator("html");
  await expect(html).not.toHaveAttribute("data-page");
  await expect(studio.screen().getByText("Alpha")).toBeVisible();
  await expect.poll(looks).toEqual(before);
  await html.evaluate((html) => void (html.dataset.page = "second"));
  await expect(studio.screen().getByText("Alpha")).toBeVisible();
  await studio.selectLayer(1);
  await studio.field("gap").fill("21");
  await studio.field("gap").press("Enter");
  await expect.poll(studio.read).toContain("gap={21}");
  await expect(studio.node(1)).toHaveCSS("row-gap", "21px");
  // It was loaded once.
  await expect(html).toHaveAttribute("data-page", "second");
  expect(readFileSync(loud, "utf8")).toContain("Loud");
});
