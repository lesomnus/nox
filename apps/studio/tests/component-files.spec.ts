import type { Page } from "@playwright/test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { expect, test, type Studio } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";
import type { ReactNode } from "react";
import Anonymous from "./anonymous";
import Banner from "./banner";
import { Price } from "./price";

function Card({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Stack gap={4}>
      <Text weight="bold">{title}</Text>
      {children}
      <Text>Member</Text>
    </Stack>
  );
}

export default function Screen() {
  return (
    <Stack padding={20} gap={12} width={360}>
      <Text>Above</Text>
      <Banner />
      <Price amount={12} />
      <Card title="First" />
      <Anonymous note="Hidden name" />
    </Stack>
  );
}
`;
const files = {
  "price.tsx": `import { Stack, Text } from "@lesomnus/nox";

export function Price({ amount }: { amount: number }) {
  return (
    <Stack direction="row" gap={4}>
      <Text>EUR</Text>
      <Text>{amount.toFixed(2)}</Text>
    </Stack>
  );
}
`,
  "banner.tsx": `import { Box, Text } from "@lesomnus/nox";

export default function Banner() {
  return (
    <Box padding={12}>
      <Text>Winter sale</Text>
    </Box>
  );
}
`,
  "anonymous.tsx": `import { Text } from "@lesomnus/nox";

export default ({ note }: { note: string }) => <Text>{note}</Text>;
`,
};
test.use({ source, files });

const bar = (page: Page) =>
  page.getByRole("navigation", { name: "Open component" });
const chosen = (page: Page) =>
  page.locator('[role="treeitem"][aria-selected="true"]');
const listed = (page: Page) =>
  page.getByRole("region", { name: "Screens" }).getByRole("listitem");
const beside = (studio: Studio, name: string) =>
  resolve(dirname(studio.file), name);
async function openFile(studio: Studio, name: string) {
  const { page } = studio;
  const path = beside(studio, name).split("/").slice(-4).join("/");
  await page.keyboard.press("ControlOrMeta+o");
  await page.getByRole("combobox", { name: /file/i }).fill(path);
  await page.getByRole("option", { name }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
async function edit(studio: Studio, row: number, name: string) {
  await studio.selectLayer(row);
  await studio.button("Edit component").click();
  await expect(bar(studio.page)).toContainText(name);
  await studio.loaded();
}
async function leave(studio: Studio) {
  await studio.button("Close component").click();
  await expect(bar(studio.page)).toHaveCount(0);
  await studio.loaded();
}

test("a file with a component opens as the component, with what a use gives", async ({
  studio,
  page,
}) => {
  await openFile(studio, "price.tsx");
  await expect(bar(page)).toContainText("profilePriceUsed in 1 place");
  await studio.loaded();
  await expect(studio.screen().getByText("12.00")).toBeVisible();
  // It is none of the screens, also after the page loads again.
  await expect(listed(page)).toHaveText(["profile"]);
  await page.reload();
  await expect(bar(page)).toContainText("Price", { timeout: 20_000 });
  await studio.loaded();
  await expect(studio.screen().getByText("12.00")).toBeVisible();
  await expect(listed(page)).toHaveText(["profile"]);
  await leave(studio);
  await expect(studio.screen().getByText("Above")).toBeVisible();

  // A window that starts there finds the way as well.
  await openFile(studio, "price.tsx");
  await expect(bar(page)).toContainText("Price");
  await studio.loaded();
  const other = await studio.another();
  await expect(bar(other.page)).toContainText("Price");
  await expect(other.screen().getByText("12.00")).toBeVisible();
  await leave(other);
  await expect(other.screen().getByText("Above")).toBeVisible();
  await other.page.context().close();
});

test("undo leads to the component of another file and back", async ({
  studio,
  page,
}) => {
  await edit(studio, 2, "Banner");
  await studio.selectLayer(0);
  await studio.field("padding").fill("20");
  await studio.field("padding").press("Enter");
  const banner = () => readFileSync(beside(studio, "banner.tsx"), "utf8");
  await expect.poll(banner).toContain("padding={20}");
  await leave(studio);
  await page.keyboard.press("ControlOrMeta+z");
  await page.getByRole("button", { name: "Open banner.tsx and undo" }).click();
  await expect.poll(banner).toBe(files["banner.tsx"]);
  await expect(bar(page)).toContainText("profileBanner");
  await expect(listed(page)).toHaveText(["profile"]);
  await leave(studio);
  await expect(studio.screen().getByText("Above")).toBeVisible();
});

test("a component that undo takes away is left", async ({ studio, page }) => {
  await studio.selectLayer(1);
  await studio.click(studio.screen().getByText("Above"), { button: "right" });
  await page.getByRole("menuitem", { name: "Create component…" }).click();
  const dialog = page.getByRole("dialog", { name: "Create component" });
  await dialog.getByLabel("Name").fill("Local");
  await dialog.getByRole("radio", { name: /this file|profile/i }).check();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(chosen(page)).toContainText("Local");
  await edit(studio, 1, "Local");
  await page.keyboard.press("ControlOrMeta+z");
  await studio.saved(source);
  await expect(bar(page)).toHaveCount(0);
  await expect(
    page.getByText("Local is not in profile.tsx any more."),
  ).toBeVisible();
  await studio.loaded();
  await expect(studio.layers().nth(1)).toContainText("Above");
  await expect(studio.screen().getByText("Winter sale")).toBeVisible();
  // Nothing of it stays.
  await studio.selectLayer(1);
  await page.keyboard.press("Delete");
  await studio.saved(source.replace("      <Text>Above</Text>\n", ""));
  await expect(page.locator(".problem-notice")).toHaveCount(0);
});

test("the file of a new component goes with it", async ({ studio, page }) => {
  const file = beside(studio, "local.tsx");
  const create = async () => {
    await studio.selectLayer(1);
    await studio.click(studio.screen().getByText("Above"), { button: "right" });
    await page.getByRole("menuitem", { name: "Create component…" }).click();
    const dialog = page.getByRole("dialog", { name: "Create component" });
    await dialog.getByLabel("Name").fill("Local");
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(chosen(page)).toContainText("Local");
    await edit(studio, 1, "Local");
  };
  await create();
  // From the screen. Nothing in the console tells of a file that is not there.
  await leave(studio);
  await page.keyboard.press("ControlOrMeta+z");
  await studio.saved(source);
  await expect.poll(() => existsSync(file)).toBe(false);
  await expect(studio.screen().getByText("Above")).toBeVisible();
  // From inside.
  await create();
  await page.keyboard.press("ControlOrMeta+z");
  await page.getByRole("button", { name: "Open profile.tsx and undo" }).click();
  await expect.poll(() => existsSync(file)).toBe(false);
  await expect(bar(page)).toHaveCount(0);
  await studio.saved(source);
  await studio.loaded();
  await expect(studio.screen().getByText("Above")).toBeVisible();
});

test.describe("with an agent", () => {
  test.use({ agent: "scripted" });
  test("a draft of a component leads into the component", async ({
    studio,
    page,
  }) => {
    const box = page.getByRole("region", { name: "Ask the assistant" });
    const ask = async (text: string) => {
      await page.keyboard.press("ControlOrMeta+k");
      const field = page.getByRole("textbox", {
        name: "Ask about the selection",
      });
      await field.fill(text);
      await field.press("Enter");
    };
    await edit(studio, 3, "Price");
    await studio.selectLayer(0);
    await ask("Make the gap larger");
    await expect(box).toContainText("The gap is 12px now.");
    await studio.button("Close component").click();
    await expect(bar(page)).toHaveCount(0);
    await studio.loaded();
    await studio.selectLayer(1);
    await page.keyboard.press("ControlOrMeta+k");
    await box.getByRole("button", { name: "Go to price" }).click();
    await expect(bar(page)).toContainText("profilePrice");
    await studio.loaded();
    await expect(studio.screen().getByText("12.00")).toBeVisible();
    await expect(listed(page)).toHaveText(["profile"]);
  });
});

test("a component whose file is deleted is left", async ({ studio, page }) => {
  await edit(studio, 3, "Price");
  await studio
    .writeOutside(
      source
        .replace("      <Price amount={12} />\n", "")
        .replace('import { Price } from "./price";\n', ""),
    )
    .catch(() => {});
  rmSync(beside(studio, "price.tsx"));
  await expect(page.getByText("price.tsx was deleted.")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  await studio.loaded();
  await expect(studio.screen().getByText("Above")).toBeVisible();
});

test("a use has no name of its own", async ({ studio, page }) => {
  for (const [row, name] of [
    [3, "Price"],
    [4, "Card"],
  ] as const) {
    await studio.selectLayer(row);
    await page.keyboard.press("F2");
    await expect(
      page.getByText(`A use of ${name} is called like its component.`),
    ).toBeVisible();
    await expect(page.getByLabel("Layer name")).toHaveCount(0);
  }
  await studio.layers().nth(3).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /^Rename/ })).toBeDisabled();
  // Enter belongs to one of them.
  await expect(
    page.getByRole("menuitem", { name: /^Edit component/ }),
  ).toContainText("Enter");
  await expect(
    page.getByRole("menuitem", { name: /^Select children/ }),
  ).not.toContainText("Enter");
  expect(studio.read()).toBe(source);
});

test("a use goes into the component of another file with its import", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  await page.keyboard.press("ControlOrMeta+c");
  await edit(studio, 2, "Banner");
  await studio.selectLayer(1);
  await page.keyboard.press("ControlOrMeta+v");
  const banner = () => readFileSync(beside(studio, "banner.tsx"), "utf8");
  await expect
    .poll(banner)
    .toBe(
      files["banner.tsx"]
        .replace(
          /(from "@lesomnus\/nox";\n)/,
          '$1import { Price } from "./price";\n',
        )
        .replace("sale</Text>\n", "sale</Text>\n      <Price amount={12} />\n"),
    );
  await expect(studio.screen().getByText("12.00")).toBeVisible();
  await expect(chosen(page)).toContainText("Price");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(banner).toBe(files["banner.tsx"]);
  await leave(studio);

  // What the screen keeps to itself stays there, and says why.
  await studio.selectLayer(4);
  await page.keyboard.press("ControlOrMeta+c");
  await edit(studio, 2, "Banner");
  await studio.selectLayer(1);
  await page.keyboard.press("ControlOrMeta+v");
  await expect(
    page.getByText("Card can only be used in profile.tsx"),
  ).toBeVisible();
  expect(banner()).toBe(files["banner.tsx"]);
});

test("an open component shows where the elements of a use go", async ({
  studio,
  page,
}) => {
  const given = page.getByRole("tree").getByRole("note");
  await expect(given).toHaveCount(0);
  await edit(studio, 4, "Card");
  await expect(studio.screen().getByText("children")).toBeVisible();
  await expect(given).toHaveText("childrenWhat a use puts here");
  const at = async (row: ReturnType<Studio["layers"]>) =>
    (await row.boundingBox())!.y;
  expect(await at(given)).toBeGreaterThan(await at(studio.layers().nth(1)));
  expect(await at(given)).toBeLessThan(await at(studio.layers().nth(2)));
});

test("a component without a name opens too", async ({ studio, page }) => {
  await edit(studio, 5, "anonymous");
  await expect(bar(page)).toContainText("Used in 1 place");
  await expect(studio.screen().getByText("Hidden name")).toBeVisible();
  await expect(listed(page)).toHaveText(["profile"]);
  await studio.selectLayer(0);
  await page.keyboard.press("Escape");
  await expect(bar(page)).toHaveCount(0);
  await studio.loaded();
  await expect(chosen(page)).toContainText("Anonymous");
});

test("Ctrl+O right after a component closes opens the dialog", async ({
  studio,
  page,
}) => {
  for (const pause of [0, 50, 150]) {
    await edit(studio, 3, "Price");
    await studio.button("Close component").click();
    await page.waitForTimeout(pause);
    await page.keyboard.press("ControlOrMeta+o");
    await expect(bar(page)).toHaveCount(0);
    await studio.loaded();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  expect(existsSync(beside(studio, "price.tsx"))).toBe(true);
});

/** A screen as Studio makes it, with whatever it shows. */
const fresh = (shown: string) =>
  `import { Stack } from "@lesomnus/nox";\n\nexport default function Fresh() {\n  return ${shown};\n}\n`;
test.describe("a screen that is still empty", () => {
  test.use({
    files: {
      ...files,
      "blank.tsx": fresh('<Stack gap="md" padding="lg"></Stack>'),
      "closed.tsx": fresh('<Stack gap="md" padding="lg" />'),
      "nothing.tsx": fresh("null"),
    },
  });

  test("takes a component of the app from another file", async ({
    studio,
    page,
  }) => {
    test.setTimeout(150_000);
    const imported = (shown: string) =>
      fresh(shown).replace(
        'nox";\n',
        'nox";\nimport Banner from "./banner";\n',
      );
    const inside = imported(
      '(\n    <Stack gap="md" padding="lg">\n      <Banner />\n    </Stack>\n  )',
    );
    for (const [name, saved] of [
      ["blank.tsx", inside],
      ["closed.tsx", inside],
      ["nothing.tsx", imported("<Banner />")],
    ]) {
      await openFile(studio, "profile.tsx");
      await expect(studio.layers()).toHaveCount(6);
      await studio.selectLayer(2);
      await page.keyboard.press("ControlOrMeta+c");
      await openFile(studio, name);
      const read = () => readFileSync(beside(studio, name), "utf8");
      const empty = page.getByRole("region", { name: "Empty screen" });
      await expect(studio.layers().or(empty).first()).toBeVisible();
      await expect(page.locator(".save-state")).toContainText(name);
      if (name !== "nothing.tsx") await studio.selectLayer(0);
      await page.keyboard.press("ControlOrMeta+v");
      await expect.poll(read).toBe(saved);
      await expect(chosen(page)).toContainText("Banner");
      await studio.loaded();
      await expect(studio.screen().getByText("Winter sale")).toBeVisible();
    }
  });
});
