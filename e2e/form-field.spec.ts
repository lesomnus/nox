import { expect, test, type Locator, type Page } from "@playwright/test";

const story = (page: Page, id: string, theme = "dark") =>
  page.goto(`/iframe.html?id=${id}&viewMode=story&globals=theme:${theme}`);
const box = async (locator: Locator) => (await locator.boundingBox())!;

test("sizes of a field include its padding", async ({ page }) => {
  await story(page, "components-form--sizes");
  const [first, second] = [
    await box(page.locator('[data-case="wrap"] input').first()),
    await box(page.locator('[data-case="wrap"] input').last()),
  ];
  expect(second.y).toBeGreaterThan(first.y + first.height);
  expect(first.width).toBe(300);
  const column = page.locator('[data-case="column"] input');
  expect((await box(column.first())).width).toBe(200);
  expect((await box(column.last())).width).toBe(300);
});

test("a hint and an error belong to their control", async ({ page }) => {
  await story(page, "components-form--messages");
  const name = page.getByRole("textbox", { name: "Name" });
  await expect(name).toHaveAccessibleDescription("Shown to the team.");
  const email = page.getByRole("textbox", { name: "Email" });
  await expect(email).toHaveAccessibleDescription("Enter a full address.");
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Hidden")).toHaveCount(0);
  const menu = page.getByRole("combobox", { name: "Role" });
  await expect(menu).toHaveAccessibleDescription("Decides what Lin can do.");
  const team = page.getByRole("combobox", { name: "Team" });
  await expect(team).toHaveAccessibleDescription("Choose a team.");

  const danger = await page
    .getByText("Enter a full address.")
    .evaluate((node) => getComputedStyle(node).color);
  const shadow = (locator: Locator) =>
    locator.evaluate((node) => getComputedStyle(node).boxShadow);
  expect(await shadow(email)).toContain(danger);
  expect(await shadow(team)).toContain(danger);
  expect(await shadow(name)).not.toContain(danger);
  await expect(page.locator('input[type="checkbox"] + span')).toHaveCSS(
    "border-top-color",
    danger,
  );
});

test("the label reaches a Checkbox and a menu", async ({ page }) => {
  await story(page, "components-form--messages");
  await page.locator("label", { hasText: "Terms" }).click();
  await expect(page.getByRole("checkbox", { name: "Terms" })).toBeChecked();
  await page.locator("label", { hasText: "Role" }).click();
  const menu = page.getByRole("combobox", { name: "Role" });
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
});

test("a menu is as high as an input and submits its value", async ({
  page,
}) => {
  await story(page, "components-form--messages");
  const menu = page.getByRole("combobox", { name: "Role" });
  const input = page.getByRole("textbox", { name: "Name" });
  expect((await box(menu)).height).toBe((await box(input)).height);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator("output")).toHaveText(
    "name=Lin&email=lin&role=Admin",
  );
});

/** The contrast of the resting outline against the page, or 1 without one. */
const outline = (locator: Locator) =>
  locator.evaluate((node) => {
    const parse = (color: string) => color.match(/[\d.]+/g)!.map(Number);
    const light = (color: number[]) => {
      const [r, g, b] = color.map((value) => {
        const c = value / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = "var(--ui-shade-16)";
    const page = light(parse(getComputedStyle(probe).color));
    probe.remove();
    const lines =
      // Not the focus ring, which has no size at rest.
      getComputedStyle(node).boxShadow.match(
        /rgba?\([^)]*\)(?= 0px 0px 0px 1px inset)/g,
      ) ?? [];
    const ratios = lines
      .map(parse)
      .filter((color) => color[3] !== 0)
      .map((color) => {
        const line = light(color);
        return (Math.max(line, page) + 0.05) / (Math.min(line, page) + 0.05);
      });
    return Math.max(1, ...ratios);
  });

for (const theme of ["dark", "light"])
  test(`fields have an outline everywhere and pictures on the page only in ${theme}`, async ({
    page,
  }) => {
    const controls = (place: Locator) => [
      place.getByRole("textbox").first(),
      place.getByRole("combobox").first(),
      place.getByRole("img", { name: "Lin" }).first(),
    ];
    await story(page, "components-form--on-surfaces", theme);
    for (const name of ["page", "canvas"])
      for (const control of controls(page.locator(`[data-case="${name}"]`)))
        expect(await outline(control), name).toBeGreaterThanOrEqual(3);
    for (const name of ["section", "card", "surface"]) {
      const [field, menu, avatar] = controls(
        page.locator(`[data-case="${name}"]`),
      );
      expect(await outline(field), name).toBeGreaterThanOrEqual(3);
      expect(await outline(menu), name).toBeGreaterThanOrEqual(3);
      expect(await outline(avatar), name).toBe(1);
    }
    await story(page, "components-form--on-dialog", theme);
    const [, menu, avatar] = controls(page.getByRole("dialog"));
    expect(await outline(menu)).toBeGreaterThanOrEqual(3);
    expect(await outline(avatar)).toBe(1);
  });

test("a date picker is a field like the others", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await story(page, "components-datepicker--in-field");
  const date = page.getByRole("button", { name: /^Date/ });
  const period = page.getByRole("button", { name: /^Period/ });
  const controls = [
    date,
    period,
    page.getByRole("textbox", { name: "Name" }),
    page.getByRole("combobox", { name: "Kind" }),
  ];
  const boxes = await Promise.all(controls.map(box));
  for (const other of boxes.slice(1)) {
    expect(other.y).toBe(boxes[0]!.y);
    expect(other.height).toBe(boxes[0]!.height);
    expect(other.width).toBeCloseTo(boxes[0]!.width, 0);
  }
  await expect(date).toHaveAccessibleDescription(/Up to today/);
  await expect(period).toHaveAccessibleDescription(/Choose a period/);
  await expect(period).toHaveAttribute("aria-invalid", "true");
  await page.getByText("Date", { exact: true }).click();
  await expect(date).toBeFocused();
});
