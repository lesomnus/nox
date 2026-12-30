import { createHash } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test, type Studio } from "./studio";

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

/** Ends once nothing changes the file any more, after any number of edits. */
const allSaved = ({ page, read }: Studio) =>
  expect
    .poll(async () => {
      const state = page.locator(".save-state:not([data-behind])");
      const names = ["data-busy", "data-saved", "data-shown"];
      const [busy, ...shown] = await Promise.all(
        names.map((name) => state.getAttribute(name)),
      );
      const now = createHash("sha256").update(read()).digest("hex");
      return busy === "false" && shown.every((revision) => revision === now);
    })
    .toBe(true);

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
      // Each frame says who has the keyboard and what the title counts, from before the first key.
      await page.evaluate(() => {
        const seen = { lost: 0, strays: 0, counts: [] as number[] };
        // A key can come between two frames.
        const heard = ({ target }: Event) => {
          if (!(target as Element).closest?.(".tidy")) seen.strays++;
        };
        addEventListener("keydown", heard, true);
        const look = () => {
          const { activeElement } = document;
          if (!activeElement?.closest(".tidy")) seen.lost++;
          const text = document.querySelector(".tidy-toggle")?.textContent;
          const count = Number(text?.replace(/\D/g, ""));
          if (seen.counts.at(-1) !== count) seen.counts.push(count);
          requestAnimationFrame(look);
        };
        look();
        Object.assign(window, { seen });
      });
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press("Enter");
        await page.waitForTimeout(pause);
      }
      await expect.poll(studio.read).not.toBe(rows(125));
      await allSaved(studio);
      await page.waitForTimeout(1500);
      const { lost, strays, counts } = await page.evaluate(
        () =>
          (
            window as unknown as {
              seen: { lost: number; strays: number; counts: number[] };
            }
          ).seen,
      );
      expect({ lost, strays }).toEqual({ lost: 0, strays: 0 });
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

/** What somebody typed in without a look at the tokens: rows of four layers. */
const rough = (count: number) => {
  const one = (all: readonly number[], i: number) => all[i % all.length];
  const row = (i: number) => `      <Stack
        direction="row"
        gap={${one([8, 9, 10, 13], i)}}
        padding={${one([12, 11, 16, 15], i)}}
        align="center"
        radius={${one([8, 7, 6, 12], i)}}
      >
        <Text weight="semibold" style={{ fontSize: ${one([14, 15, 16, 13], i)} }}>
          Order ${i}
        </Text>
        <Text color="muted">Pending ${i}</Text>
        <Button type="button">Open ${i}</Button>
      </Stack>
`;
  return `import { Button, Stack, Text } from "@lesomnus/nox";

export default function Rough() {
  return (
    <Stack gap="md" padding={24}>
${Array.from({ length: count }, (_, i) => row(i)).join("")}    </Stack>
  );
}
`;
};
test.describe("Tidy on 500 layers with rough values", () => {
  test.describe.configure({ timeout: 240_000 });
  test.use({ source: rough(125) });
  for (const pause of [0, 900])
    test(`counts down at once with ${pause} ms between the edits`, async ({
      studio,
      page,
    }) => {
      const { region, toggle } = tidy(page);
      await expect(toggle).toBeVisible();
      await toggle.click();
      const apply = region.getByRole("button", { name: /^Apply to / });
      await expect(apply.nth(3)).toBeVisible();
      // Every count that a frame of the page shows, and how long a click took to change it.
      await page.evaluate(() => {
        const seen = { counts: [] as number[], took: [] as number[] };
        let pressed = 0;
        addEventListener("click", () => (pressed = performance.now()), true);
        const look = () => {
          const text = document.querySelector(".tidy-toggle")?.textContent;
          const count = Number(text?.replace(/\D/g, ""));
          if (seen.counts.at(-1) !== count) {
            seen.counts.push(count);
            if (pressed) seen.took.push(performance.now() - pressed);
            pressed = 0;
          }
          requestAnimationFrame(look);
        };
        look();
        Object.assign(window, { seen });
      });
      const seen = () =>
        page.evaluate(
          () =>
            (
              window as unknown as {
                seen: { counts: number[]; took: number[] };
              }
            ).seen,
        );
      const [start] = (await seen()).counts;
      for (let i = 1; i <= 10; i++) {
        await apply.nth(3).evaluate((button: HTMLElement) => button.click());
        await expect
          .poll(async () => Math.min(...(await seen()).counts))
          .toBeLessThanOrEqual(start - i);
        await page.waitForTimeout(pause);
      }
      await allSaved(studio);
      await page.waitForTimeout(2000);
      const { counts, took } = await seen();
      const said = `${counts} after ${took.map(Math.round)} ms`;
      test.info().annotations.push({ type: "counts", description: said });
      // Most of them, as other programs use the machine too.
      expect(took.sort((a, b) => a - b)[4], said).toBeLessThan(200);
      expect(counts).toEqual([...counts].sort((a, b) => b - a));
      expect(counts.at(-1)).toBeLessThanOrEqual(start - 10);
      // What is left is what a new look at the file finds.
      await page.reload();
      await expect(toggle).toHaveText(`Tidy · ${counts.at(-1)}`);
    });
});
