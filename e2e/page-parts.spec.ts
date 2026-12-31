import { expect, test, type Page } from "@playwright/test";

/** Stat, EmptyState, PageHeader, SettingSection, DangerZone, Alert and Badge: what only a browser can tell. */
const open = (page: Page, story: string, width: number, theme = "dark") =>
  page.goto(
    `/iframe.html?id=components-${story}&viewMode=story&globals=theme:${theme}&args=width:${width}`,
  );

for (const story of [
  "stat--cards",
  "stat--parts",
  "emptystate--default",
  "pageheader--parts",
  "settingsection--default",
  "settingsection--parts",
  "dangerzone--default",
  "alert--parts",
  "alert--actions",
  "controlfield--switches",
  "controlfield--checkboxes",
])
  for (const width of [240, 900])
    test(`${story} fits into ${width}px`, async ({ page }) => {
      await open(page, story, width);
      const frame = page.locator("[data-frame]");
      await expect(frame).toBeVisible();
      const outside = await frame.evaluate((node) => {
        const { left, right } = node.getBoundingClientRect();
        return [...node.querySelectorAll("*")]
          .filter((child) => {
            const box = child.getBoundingClientRect();
            return box.right > right + 1 || box.left < left - 1;
          })
          .map((child) => child.outerHTML.slice(0, 120));
      });
      expect(outside).toEqual([]);
    });

test("the actions of a page header go below the text when it is narrow", async ({
  page,
}) => {
  const boxes = async () => ({
    text: (await page.getByText("Plans, invoices").boundingBox())!,
    button: (await page.getByRole("button", { name: "Export" }).boundingBox())!,
  });
  await open(page, "pageheader--default", 480);
  let { text, button } = await boxes();
  expect(button.y).toBeGreaterThan(text.y + text.height);
  await open(page, "pageheader--default", 500);
  ({ text, button } = await boxes());
  expect(button.y).toBeLessThan(text.y + text.height);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Billing");
});

test("the card of a setting section is beside its title, or below when it is narrow", async ({
  page,
}) => {
  const contact = page.getByRole("group", { name: "Contact" });
  const boxes = async () => ({
    title: (await contact.getByRole("heading", { level: 2 }).boundingBox())!,
    field: (await contact.getByLabel("Email").boundingBox())!,
  });
  await open(page, "settingsection--default", 640);
  await expect(contact).toHaveAccessibleDescription(/^How we reach you/);
  let { title, field } = await boxes();
  expect(field.y).toBeGreaterThan(title.y + title.height);
  await open(page, "settingsection--default", 660);
  ({ title, field } = await boxes());
  expect(field.x).toBeGreaterThan(title.x + title.width);
  // The titles of all sections are in one line, and so are the cards.
  const lefts = await page
    .getByRole("textbox")
    .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().x));
  expect(new Set(lefts).size).toBe(1);
});

test("a badge is as wide as its word, wherever it is", async ({ page }) => {
  await page.goto(
    "/iframe.html?id=components-badge--in-containers&viewMode=story",
  );
  const badges = page.locator("[data-tone]");
  await expect(badges).toHaveCount(6);
  const boxes = await badges.evaluateAll((nodes) =>
    nodes.map((node) => {
      const { x, width, height } = node.getBoundingClientRect();
      const parent = node.parentElement!.getBoundingClientRect();
      return {
        width,
        height,
        start: x - parent.x,
        end: parent.right - x - width,
      };
    }),
  );
  const [inText, stack, center, stretch, grid, row] = boxes;
  for (const box of [stack, center, grid, row]) {
    expect(box.width).toBeCloseTo(inText.width, 0);
    expect(box.height).toBeCloseTo(inText.height, 0);
  }
  expect(stack.start).toBeCloseTo(0, 0);
  // The parent can still place it, and a width of its own wins.
  expect(center.start).toBeCloseTo(center.end, 0);
  expect(stretch.width).toBeGreaterThan(2 * inText.width);
});

test("figures keep their place while they are pending", async ({ page }) => {
  const heights = () =>
    page
      .getByRole("listitem")
      .evaluateAll((items) =>
        items.map((item) => item.getBoundingClientRect().height),
      );
  await open(page, "stat--cards", 900);
  await expect(page.getByRole("listitem")).toHaveCount(4);
  const shown = await heights();
  await open(page, "stat--pending", 900);
  await expect(page.getByRole("listitem")).toHaveCount(4);
  const pending = await heights();
  for (const [index, height] of shown.entries())
    expect(Math.abs(pending[index] - height)).toBeLessThanOrEqual(1);
});

test("an action in a danger zone asks before it acts", async ({ page }) => {
  await open(page, "dangerzone--default", 640);
  const zone = page.getByRole("region", { name: "Danger zone" });
  const archive = zone.getByRole("button", { name: "Archive", exact: true });
  await archive.click();
  await expect(zone).toContainText("Nobody can change it");
  await zone.getByRole("button", { name: "Confirm: archive" }).click();
  await expect(zone).toContainText("It is archived.");
});

test("an alert goes away when the app removes it", async ({ page }) => {
  await open(page, "alert--actions", 520);
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("The payment failed");
  await alert.getByRole("button", { name: "Dismiss" }).click();
  await expect(alert).toHaveCount(0);
});

for (const theme of ["dark", "light"])
  for (const story of ["badge--surfaces", "alert--tones", "stat--cards"])
    test(`text of ${story} has enough contrast in ${theme}`, async ({
      page,
    }) => {
      await open(page, story, 720, theme);
      await expect(page.locator(".ui-showcase")).toBeVisible();
      const low = await page.locator(".ui-showcase").evaluate((root) => {
        // The canvas turns every notation of a color into bytes.
        const context = document.createElement("canvas").getContext("2d", {
          willReadFrequently: true,
        })!;
        const blend = (colors: string[]) => {
          context.clearRect(0, 0, 1, 1);
          for (const color of colors) {
            context.fillStyle = color;
            context.fillRect(0, 0, 1, 1);
          }
          return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const light = (rgb: number[]) => {
          const [r, g, b] = rgb.map((v) => {
            const s = v / 255;
            return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const found: string[] = [];
        for (const node of root.querySelectorAll("*")) {
          const text = [...node.childNodes].some(
            (child) => child.nodeType === 3 && child.textContent!.trim(),
          );
          if (!text) continue;
          const surfaces: string[] = [];
          for (let at: Element | null = node; at; at = at.parentElement)
            surfaces.unshift(getComputedStyle(at).backgroundColor);
          const back = light(blend(surfaces));
          const front = light(
            blend([...surfaces, getComputedStyle(node).color]),
          );
          const ratio =
            (Math.max(back, front) + 0.05) / (Math.min(back, front) + 0.05);
          if (ratio < 4.5) found.push(`${node.textContent} ${ratio}`);
        }
        return found;
      });
      expect(low).toEqual([]);
    });

test("figures fill their lines at every width", async ({ page }) => {
  for (const width of [280, 336, 500, 736, 1100]) {
    await open(page, "stat--group", width);
    for (const count of [8, 5]) {
      const group = page.getByRole("list", { name: `${count} figures` });
      const lines = await group.evaluate((node) => {
        const own = node.getBoundingClientRect();
        const found = new Map<number, { right: number; count: number }>();
        for (const child of node.children) {
          const box = child.getBoundingClientRect();
          const line = found.get(Math.round(box.top)) ?? { right: 0, count: 0 };
          line.right = Math.max(line.right, box.right);
          line.count++;
          found.set(Math.round(box.top), line);
        }
        return [...found.values()].map((line) => ({
          gap: Math.abs(own.right - line.right),
          count: line.count,
        }));
      });
      for (const line of lines) expect(line.gap).toBeLessThan(1);
      const counts = lines.map((line) => line.count);
      if (count === 8)
        expect(new Set(counts).size, `${width}px: ${counts}`).toBe(1);
    }
  }
});

test("a Section in a Grid is as high as its content", async ({ page }) => {
  await page.goto("/iframe.html?id=primitives-grid--cards&viewMode=story");
  const heights = (align: string) =>
    page
      .locator(`[data-align=${align}] > *`)
      .evaluateAll((nodes) =>
        nodes.map((node) => Math.round(node.getBoundingClientRect().height)),
      );
  await expect(page.locator("[data-align=none]")).toBeVisible();
  const [short, long] = await heights("none");
  expect(short).toBeLessThan(long - 80);
  const equal = await heights("stretch");
  expect(equal[0]).toBe(equal[1]);
});
