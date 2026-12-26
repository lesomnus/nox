import type { Page } from "@playwright/test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { expect, test, type Studio } from "./studio";

const source = `import { useState } from "react";
import { Box, Button, Stack, Text } from "@lesomnus/nox";

export default function Screen({ title = "Orders" }: { title?: string }) {
  const [count, setCount] = useState(3);
  return (
    <Stack padding={20} gap={12}>
      <Text weight="bold">{title}</Text>
      <Box padding={8}>
        <Text>{count}</Text>
      </Box>
      <Button onClick={() => setCount(4)}>More</Button>
    </Stack>
  );
}
`;
test.use({ source });

const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Create component" });
/** Asks for a component made of the selection, through the context menu. */
async function create(studio: Studio, page: Page, text: string, name: string) {
  await studio.click(studio.screen().getByText(text, { exact: true }), {
    button: "right",
  });
  await page.getByRole("menuitem", { name: "Create component…" }).click();
  await dialog(page).getByLabel("Name").fill(name);
}
const submit = (page: Page) =>
  dialog(page).getByRole("button", { name: "Create component" }).click();

test("a part of a screen becomes a component in a file of its own", async ({
  studio,
  page,
}) => {
  const file = studio.file.replace("profile.tsx", "order-count.tsx");
  try {
    await studio.selectLayer(1);
    await studio
      .layers()
      .nth(2)
      .click({ modifiers: ["Shift"] });
    await page.keyboard.press("Control+/");
    await page
      .getByRole("combobox", { name: "Find an action" })
      .fill("create component");
    await page.keyboard.press("Enter");
    await dialog(page).getByLabel("Name").fill("order count");
    await expect(dialog(page)).toContainText(
      "Creates OrderCount in order-count.tsx.",
    );
    await submit(page);
    await expect(dialog(page)).toHaveCount(0);
    const saved = source
      .replace("{ Box, Button, Stack, Text }", "{ Button, Stack }")
      .replace(
        'from "@lesomnus/nox";\n',
        'from "@lesomnus/nox";\nimport { OrderCount } from "./order-count";\n',
      )
      .replace(
        /<Text weight[\s\S]*<\/Box>/,
        "<OrderCount title={title} count={count} />",
      );
    await studio.saved(saved);
    expect(readFileSync(file, "utf8"))
      .toBe(`import { Box, Text } from "@lesomnus/nox";

export function OrderCount({ title, count }: { title: string; count: number }) {
  return (
    <>
      <Text weight="bold">{title}</Text>
      <Box padding={8}>
        <Text>{count}</Text>
      </Box>
    </>
  );
}
`);
    // The canvas shows the same, and the instance is selected.
    await expect(studio.screen().getByText("Orders")).toBeVisible();
    await expect(studio.screen().getByText("3")).toBeVisible();
    await expect(studio.layers()).toHaveCount(3);
    await expect(
      page.locator('[role="treeitem"][aria-selected="true"]'),
    ).toContainText("OrderCount");
    await studio.click(studio.screen().getByRole("button", { name: "More" }));
    await studio.click(studio.screen().getByText("Orders"));
    await studio.button("Edit component").click();
    await expect(
      page.getByRole("navigation", { name: "Open component" }),
    ).toContainText("OrderCountUsed in 1 place");
    await page.getByRole("button", { name: "Close component" }).click();
    await expect(studio.layers()).toHaveCount(3);
    await expect(
      page.locator('[role="treeitem"][aria-selected="true"]'),
    ).toContainText("OrderCount");
    await studio.loaded();
    // One step takes both back, and brings both again.
    const part = readFileSync(file, "utf8");
    await page.keyboard.press("Control+z");
    await studio.saved(source);
    expect(existsSync(file)).toBe(false);
    await expect(studio.screen().getByText("Orders")).toBeVisible();
    await page.keyboard.press("Control+Shift+z");
    await studio.saved(saved);
    expect(readFileSync(file, "utf8")).toBe(part);
    await expect(studio.screen().getByText("Orders")).toBeVisible();
    // Whatever was written since is not thrown away.
    writeFileSync(file, `${part}// Mine\n`);
    await page.keyboard.press("Control+z");
    await studio.saved(source);
    await expect(page.getByText("order-count.tsx stays")).toBeVisible();
    expect(existsSync(file)).toBe(true);

    await studio.selectLayer(1);
    await page.locator(".viewport").focus();
    await page.keyboard.press("Control+/");
    await page
      .getByRole("combobox", { name: "Find an action" })
      .fill("create component");
    await page.keyboard.press("Enter");
    await dialog(page).getByLabel("Name").fill("OrderCount");
    await submit(page);
    await expect(dialog(page).getByRole("alert")).toContainText(
      "order-count.tsx exists already",
    );
    expect(studio.read()).toBe(source);
  } finally {
    rmSync(file, { force: true });
  }
});

test("a component can stay in the file of the screen", async ({
  studio,
  page,
}) => {
  await create(studio, page, "3", "Amount");
  await dialog(page).getByText("This file").click();
  await expect(dialog(page)).toContainText("Creates Amount in profile.tsx.");
  await submit(page);
  await expect(dialog(page)).toHaveCount(0);
  await studio.saved(
    source.replace(/<Box[\s\S]*<\/Box>/, "<Amount count={count} />") +
      `
function Amount({ count }: { count: number }) {
  return (
    <Box padding={8}>
      <Text>{count}</Text>
    </Box>
  );
}
`,
  );
  await expect(
    page.locator('[role="treeitem"][aria-selected="true"]'),
  ).toHaveText(/Amount/);
  await expect(studio.screen().getByText("3")).toBeVisible();
});

test("a handler stays on the screen", async ({ studio, page }) => {
  await create(studio, page, "More", "more button");
  await dialog(page).getByText("This file").click();
  await submit(page);
  await expect(dialog(page)).toHaveCount(0);
  await studio.saved(
    source.replace(
      "<Button onClick={() => setCount(4)}>More</Button>",
      "<MoreButton onClick={() => setCount(4)} />",
    ) +
      `
function MoreButton({ onClick }: { onClick: () => void }) {
  return <Button onClick={onClick}>More</Button>;
}
`,
  );
  await expect(studio.screen().getByText("3")).toBeVisible();
});

test.describe("with more on the screen", () => {
  const more = source
    .replace("const [count", 'const total = Object("More");\n  const [count')
    .replace(
      "      <Button",
      `      {/* Only for some */}
      {count > 2 && <Text>Many</Text>}
      <Button`,
    )
    .replace(">More<", " title={total}>More<");
  test.use({ source: more });

  test("a comment and a condition go along", async ({ studio, page }) => {
    await studio.selectLayer(2);
    await studio
      .layers()
      .nth(4)
      .click({ modifiers: ["Shift"] });
    await page.keyboard.press("Control+/");
    const find = page.getByRole("combobox", { name: "Find an action" });
    await find.fill("create component");
    await page.keyboard.press("Enter");
    await dialog(page).getByLabel("Name").fill("Amount");
    await dialog(page).getByText("This file").click();
    await submit(page);
    await expect(dialog(page)).toHaveCount(0);
    await studio.saved(
      more.replace(
        /<Box padding[\s\S]*Many<\/Text>}/,
        "<Amount count={count} />",
      ) +
        `
function Amount({ count }: { count: number }) {
  return (
    <>
      <Box padding={8}>
        <Text>{count}</Text>
      </Box>
      {/* Only for some */}
      {count > 2 && <Text>Many</Text>}
    </>
  );
}
`,
    );
    await expect(studio.screen().getByText("Many")).toBeVisible();
  });

  test("says what is in the way", async ({ studio, page }) => {
    // Elements that are not neighbours.
    await studio.selectLayer(1);
    await studio
      .layers()
      .nth(5)
      .click({ modifiers: ["Control"] });
    await page.keyboard.press("Control+/");
    const find = page.getByRole("combobox", { name: "Find an action" });
    await find.fill("create component");
    const option = page.getByRole("option", { name: "Create component…" });
    await expect(option).toHaveAttribute("aria-disabled", "true");
    await expect(option).toContainText(
      "Select elements that are next to each other.",
    );
    await page.keyboard.press("Escape");

    // A right click on one of several is about all of them.
    await studio.selectLayer(1);
    await create(studio, page, "More", "more");
    await submit(page);
    await expect(dialog(page).getByRole("alert")).toContainText(
      "Studio cannot work out the type of total. Give it one in the source, e.g. const total: number = …",
    );
    // The same for the other place.
    await dialog(page).getByText("This file").click();
    await expect(dialog(page).getByRole("alert")).toHaveCount(0);
    await submit(page);
    await expect(dialog(page).getByRole("alert")).toContainText(
      "Studio cannot work out the type of total.",
    );
    for (const [name, problem] of [
      ["Screen", "Screen already means something else in this file."],
      ["3 items", "Start with a letter."],
      ["주문", "Use at least one letter from A to Z."],
    ]) {
      await dialog(page).getByLabel("Name").fill(name);
      await submit(page);
      await expect(dialog(page).getByRole("alert")).toContainText(problem);
    }
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    expect(studio.read()).toBe(more);
    expect(existsSync(studio.file.replace("profile.tsx", "more.tsx"))).toBe(
      false,
    );
  });
});
