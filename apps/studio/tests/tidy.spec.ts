import type { Page } from "@playwright/test";
import { format, resolveConfig } from "prettier";
import { expect, test, type Studio } from "./studio";

const source = `import { Box, Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack direction="column" gap={14} padding={24} width={400}>
      <Stack style={{ gap: 8, padding: 16, boxShadow: "0 1px 2px #000" }}>
        <Text style={{ color: "#a0a0a0" }}>Lin Park</Text>
        <Text variant="body">Designer</Text>
      </Stack>
      <Box>
        <Stack gap="sm" background="#1a1a1a">
          <Text>Seoul</Text>
        </Stack>
      </Box>
    </Stack>
  );
}
`;
/** What of it leaves the screen as it is. */
const exact = `import { Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack gap={14} padding="xl" width={400}>
      <Stack gap="sm" padding="lg" style={{ boxShadow: "0 1px 2px #000" }}>
        <Text color="muted">Lin Park</Text>
        <Text>Designer</Text>
      </Stack>
      <Stack gap="sm" background="#1a1a1a">
        <Text>Seoul</Text>
      </Stack>
    </Stack>
  );
}
`;
const tidied = exact
  .replace("gap={14}", 'gap="lg"')
  .replace("#1a1a1a", "surface");
test.use({ source, agent: "scripted" });

const parts = (page: Page) => {
  const tidy = page.getByRole("region", { name: "Tidy" });
  const box = page.getByRole("region", { name: "Ask the assistant" });
  return {
    tidy,
    toggle: tidy.getByRole("button", { name: /^Tidy · / }),
    in: (name: string) => tidy.getByRole("button", { name, exact: true }),
    box,
    field: page.getByRole("textbox", { name: "Ask about the selection" }),
    save: box.getByRole("button", { name: "Save", exact: true }),
  };
};
const isClean = async (text: string) =>
  expect(
    await format(text, {
      ...(await resolveConfig("apps/studio/fixtures/profile.tsx")),
      parser: "typescript",
    }),
  ).toBe(text);

/** Every computed style and the place of what somebody sees, without the names of Nox. */
const looks = (studio: Studio) =>
  studio
    .screen()
    .locator("[data-nox-node]")
    .evaluateAll((nodes) =>
      nodes
        // The wrapper goes away, and nothing of it can be seen.
        .filter((node) => !node.matches("[data-nox-node=n4]:has(> div)"))
        .map((node) => {
          const { x, y, width, height } = node.getBoundingClientRect();
          const css = getComputedStyle(node);
          const styles = [...css]
            .filter((name) => !name.startsWith("--"))
            // What was in the wrapper is an item of the column now. There, 0 is called auto.
            .map((name) =>
              `${name}: ${css.getPropertyValue(name)}`.replace(
                /^(min-(?:height|block-size)): auto$/,
                "$1: 0px",
              ),
            );
          return { text: node.textContent, x, y, width, height, styles };
        }),
    );

test("what is exact is applied without the assistant, as one step, and the screen stays", async ({
  studio,
  page,
}) => {
  const { tidy, toggle, in: button } = parts(page);
  await expect(toggle).toHaveText("Tidy · 9");
  await toggle.click();
  await expect(tidy.getByRole("group", { name: "Exact" })).toContainText(
    '16 → padding="lg"',
  );
  await expect(
    tidy.getByRole("group", { name: "For you to look at" }),
  ).toContainText("2 px more");
  const before = await looks(studio);
  await button("Apply 7 exact ones").click();
  await studio.saved(exact);
  await isClean(exact);
  expect(await looks(studio)).toEqual(before);
  await expect(toggle).toHaveText("Tidy · 2");
  await expect(button("Ask the assistant for 2")).toBeVisible();
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+z");
  await studio.saved(source);
});

test("the assistant does the rest, and the person reviews and saves it", async ({
  studio,
  page,
}) => {
  const { toggle, in: button, box, save } = parts(page);
  await toggle.click();
  await button("Apply 7 exact ones").click();
  await studio.saved(exact);
  await button("Ask the assistant for 2").click();
  await expect(save).toBeVisible({ timeout: 20_000 });
  await expect(box).toContainText("I tidied up 2 of 2 values.");
  await expect(studio.node(0)).toHaveCSS("gap", "16px");
  await box.getByRole("button", { name: "more" }).click();
  await expect(box).toContainText("Changes the look");
  await expect(box).not.toContainText("Exact");
  expect(studio.read()).toBe(exact);
  await save.click();
  await studio.saved(tidied);
  await isClean(tidied);
  await expect(toggle).toHaveCount(0);
});

test("asks for the rest only, while what is exact waits for the person", async ({
  studio,
  page,
}) => {
  const { toggle, in: button, box, save } = parts(page);
  await studio.selectLayer(0);
  await toggle.click();
  await button("Ask the assistant for the other 2").click();
  await expect(save).toBeVisible({ timeout: 20_000 });
  await expect(box).toContainText("I tidied up 2 of 2 values.");
  await save.click();
  await studio.saved(
    source.replace("gap={14}", 'gap="lg"').replace("#1a1a1a", "surface"),
  );
});

test("a request in words has everything, in groups", async ({
  studio,
  page,
}) => {
  const { box, field, save } = parts(page);
  await page.getByRole("region", { name: "Canvas" }).focus();
  await page.keyboard.press("Control+k");
  await expect(field).toBeFocused();
  await box.getByRole("button", { name: "Tidy this screen" }).click();
  await expect(save).toBeVisible({ timeout: 20_000 });
  await expect(box).toContainText("I tidied up 9 of 9 values.");
  await box.getByRole("button", { name: "more" }).click();
  await expect(box).toContainText("Exact");
  await expect(box).toContainText("Changes the look");
  await save.click();
  await studio.saved(tidied);
});

test("is about the selected layer and what is in it, and leads to it", async ({
  studio,
  page,
}) => {
  const { tidy, toggle } = parts(page);
  await studio.selectLayer(1);
  await expect(toggle).toHaveText("Tidy · 4");
  await toggle.click();
  await tidy.getByRole("button", { name: /color/ }).click();
  await expect(studio.layers().nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(toggle).toHaveText("Tidy · 1");
  // The list is still open.
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await studio.selectLayer(6);
  await expect(toggle).toHaveCount(0);
});

test.describe("without an assistant", () => {
  test.use({ agent: "off" });
  test("only what is exact is offered", async ({ studio, page }) => {
    const { tidy, toggle, in: button } = parts(page);
    await toggle.click();
    await expect(tidy.getByRole("button", { name: /assistant/ })).toHaveCount(
      0,
    );
    await button("Apply 7 exact ones").click();
    await studio.saved(exact);
    await expect(toggle).toHaveText("Tidy · 2");
    await expect(tidy.getByRole("button", { name: /^Apply/ })).toHaveCount(0);
  });
});

test.describe("rows of a list", () => {
  const list = `import { Stack, Text } from "@lesomnus/nox";

export default function Names() {
  return (
    <Stack gap="sm">
      {["Lin", "Noor"].map((name) => (
        <Stack key={name} gap={12}>
          <Text>{name}</Text>
        </Stack>
      ))}
    </Stack>
  );
}
`;
  test.use({ source: list, agent: "off" });
  test("change after the person agreed", async ({ studio, page }) => {
    const { toggle, in: button } = parts(page);
    await toggle.click();
    await button("Apply the exact one").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await studio.saved(list);
    await dialog.getByRole("button", { name: "Change all 2 rows" }).click();
    await studio.saved(list.replace("gap={12}", 'gap="md"'));
  });
});

test.describe("a class of the element", () => {
  test.use({
    source: `import { Stack } from "@lesomnus/nox";
import styles from "./profile.module.css";

export default function Note() {
  return (
    <Stack gap="sm">
      <p className={styles.note} style={{ padding: 30 }}>
        Note
      </p>
    </Stack>
  );
}
`,
    files: { "profile.module.css": ".note {\n  padding: 30px;\n}\n" },
  });
  test("says what its style says again", async ({ studio, page }) => {
    await expect(studio.layers()).toHaveCount(2);
    const { tidy, toggle, in: button } = parts(page);
    await expect(toggle).toHaveText("Tidy · 1");
    await toggle.click();
    await expect(tidy).toContainText("the class says it");
    // Another rule could win, so somebody has to look.
    await expect(button("Ask the assistant for 1")).toBeVisible();
    await expect(tidy.getByRole("button", { name: /^Apply/ })).toHaveCount(0);
  });
});
