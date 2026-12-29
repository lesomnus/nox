import type { Page } from "@playwright/test";
import { expect, test } from "./studio";

/** More layers than an agent may change at once. A person selects as many as there are. */
const many = 400;
const list = (attributes: string, count = many) =>
  `import { Stack, Text } from "@lesomnus/nox";

export default function Many() {
  return (
    <Stack gap="xs">
${Array.from({ length: count }, (_, i) => `      <Text${attributes}>Line ${i}</Text>\n`).join("")}    </Stack>
  );
}
`;
test.describe.configure({ timeout: 120_000 });

test.describe("400 selected layers", () => {
  test.use({ source: list("") });
  test("get an opacity or go away in one step", async ({ studio, page }) => {
    await studio.selectLayer(1);
    await page.locator(".viewport").focus();
    await page.keyboard.press("Control+a");
    await expect(page.locator('[aria-label="Layers"]').first()).toBeVisible();
    await page.keyboard.press("5");
    await studio.saved(list(" style={{ opacity: 0.5 }}"));
    await expect(studio.node(many)).toHaveCSS("opacity", "0.5");
    await page.keyboard.press("Control+z");
    await studio.saved(list(""));
    await page.keyboard.press("Delete");
    await expect.poll(studio.read).not.toContain("<Text");
    await expect(studio.layers()).toHaveCount(1);
    await page.locator(".viewport").focus();
    await page.keyboard.press("Control+z");
    await studio.saved(list(""));
  });
});

const tidy = (page: Page) => {
  const region = page.getByRole("region", { name: "Tidy" });
  return { region, toggle: region.getByRole("button", { name: /^Tidy · / }) };
};
test.describe("400 values to tidy up", () => {
  test.use({ source: list(' style={{ color: "var(--ui-muted)" }}') });
  test("are applied in one step", async ({ studio, page }) => {
    const { region, toggle } = tidy(page);
    await expect(toggle).toHaveText(`Tidy · ${many}`);
    await toggle.click();
    await region
      .getByRole("button", { name: `Apply ${many} exact ones` })
      .click();
    await studio.saved(list(' color="muted"'));
    await expect(toggle).toHaveCount(0);
    await page.locator(".viewport").focus();
    await page.keyboard.press("Control+z");
    await studio.saved(list(' style={{ color: "var(--ui-muted)" }}'));
  });
});

/** Rows of four layers with a gap and a padding that are tokens. */
const rows = (
  count: number,
) => `import { Box, Stack, Text } from "@lesomnus/nox";

export default function Rows() {
  return (
    <Stack gap="xs">
${Array.from(
  { length: count },
  (_, i) => `      <Stack direction="row" gap={12}>
        <Text>Row ${i}</Text>
        <Box padding={8}>
          <Text>Cell ${i}</Text>
        </Box>
      </Stack>
`,
).join("")}    </Stack>
  );
}
`;
test.describe("Tidy by keyboard on a large screen", () => {
  test.use({ source: rows(125) });
  for (const pause of [100, 700])
    test(`keeps the keyboard with an Enter every ${pause} ms`, async ({
      studio,
      page,
    }) => {
      const { region, toggle } = tidy(page);
      await expect(toggle).toHaveText("Tidy · 250");
      await toggle.click();
      const button = region
        .getByRole("button", { name: /^Apply to Gap of Stack/ })
        .nth(2);
      await button.focus();
      // Each frame says who has the keyboard and what the title counts.
      await page.evaluate(() => {
        const seen = { lost: 0, counts: [] as number[] };
        const look = () => {
          const { activeElement } = document;
          if (!activeElement?.closest(".tidy")) seen.lost++;
          const text = document.querySelector(".tidy-toggle")?.textContent;
          const count = Number(text?.replace(/\D/g, ""));
          if (seen.counts.at(-1) !== count) seen.counts.push(count);
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
        Object.assign(window, { seen });
      });
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press("Enter");
        await page.waitForTimeout(pause);
      }
      await expect.poll(studio.read).not.toBe(rows(125));
      await studio.saved(studio.read());
      await page.waitForTimeout(1500);
      const { lost, counts } = await page.evaluate(
        () =>
          (window as unknown as { seen: { lost: number; counts: number[] } })
            .seen,
      );
      expect(lost).toBe(0);
      // One less for each, and never more or fewer in between.
      expect(counts).toEqual(counts.map((_, i) => 250 - i));
      expect(counts.length).toBeGreaterThan(1);
      const left = studio.read().match(/gap=\{12\}|padding=\{8\}/g)!.length;
      expect(counts.at(-1)).toBe(left);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(
        page.locator('[role="treeitem"][aria-selected="true"]'),
      ).toHaveCount(0);
    });
});
