import type { Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { expect, test, type Studio } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";
import { Inner } from "./inner";
import { Outer } from "./outer";

export default function Screen() {
  return (
    <Stack padding={20} gap={12} width={360}>
      <Text>Above</Text>
      <Outer />
      <Inner />
    </Stack>
  );
}
`;
const outer = `import { Stack, Text } from "@lesomnus/nox";
import { Inner } from "./inner";

export function Outer() {
  return (
    <Stack gap={4}>
      <Text>Outer text</Text>
      <Inner />
    </Stack>
  );
}
`;
const inner = `import { Stack, Text } from "@lesomnus/nox";

export function Inner() {
  return (
    <Stack gap={4}>
      <Text>Inner text</Text>
    </Stack>
  );
}
`;
/** Twice, so that every level has two more. */
const endless = inner
  .replace("\n\n", '\nimport { Outer } from "./outer";\n\n')
  .replace("    </Stack>", "      <Outer />\n      <Outer />\n    </Stack>");
const bar = (page: Page) =>
  page.getByRole("navigation", { name: "Open component" });
const problem = (page: Page) => page.locator(".problem-notice");
/** Nothing that is told above the canvas is on top of something else there, at any width. */
async function expectApart(page: Page) {
  const size = page.viewportSize()!;
  for (const width of [900, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: size.height });
    const path = (await bar(page).boundingBox())!;
    const notice = (await problem(page).boundingBox())!;
    expect(path.y + path.height, `${width}`).toBeLessThanOrEqual(notice.y);
    for (const box of [path, notice])
      expect(box.x + box.width, `${width}`).toBeLessThanOrEqual(width);
    // Fails if something else would take the click.
    await page
      .getByRole("button", { name: "Close component" })
      .click({ trial: true });
  }
  await page.setViewportSize(size);
}
const beside = (studio: Studio, name: string) =>
  resolve(dirname(studio.file), name);

test.describe("with the types of the app", () => {
  test.use({
    source,
    types: true,
    files: { "outer.tsx": outer, "inner.tsx": inner },
  });

  test("a component does not go into one that it contains", async ({
    studio,
    page,
  }) => {
    const reason = "Outer cannot be inside Inner: Outer contains Inner.";
    await studio.selectLayer(2);
    await page.keyboard.press("ControlOrMeta+c");
    await studio.selectLayer(3);
    await studio.button("Edit component").click();
    await expect(bar(page)).toContainText("Inner");
    await studio.loaded();
    await studio.click(studio.screen().getByText("Inner text"));

    // The list says so at once. The types of the app take a moment after Studio started.
    const option = page.getByRole("option", { name: /^Outer/ });
    await expect(async () => {
      await page.keyboard.press("/");
      await page
        .getByRole("combobox", { name: "Find a component" })
        .fill("Outer");
      const found = await option.isVisible();
      if (!found) await page.keyboard.press("Escape");
      expect(found).toBe(true);
    }).toPass({ timeout: 60_000 });
    await expect(option).toHaveAttribute("aria-disabled", "true");
    await expect(option).toContainText(reason);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");

    await studio.click(studio.screen().getByText("Inner text"));
    await page.keyboard.press("ControlOrMeta+v");
    await expect(page.getByText(reason)).toBeVisible();
    expect(readFileSync(beside(studio, "inner.tsx"), "utf8")).toBe(inner);
  });
});

test.describe("with components of the same file", () => {
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";
function Leaf() {
  return (
    <Stack gap={4}>
      <Text>Leaf text</Text>
    </Stack>
  );
}
function Branch() {
  return (
    <Stack gap={4}>
      <Leaf />
    </Stack>
  );
}
function Twig() {
  return <Text>Twig text</Text>;
}
export default function Screen() {
  return (
    <Stack padding={20} gap={12} width={360}>
      <Branch />
      <Leaf />
      <Twig />
    </Stack>
  );
}
`,
    types: true,
    files: {},
  });
  test("the list says why one cannot be inserted", async ({ studio, page }) => {
    await studio.selectLayer(2);
    await studio.button("Edit component").click();
    await expect(bar(page)).toContainText("Leaf");
    await studio.loaded();
    await studio.click(studio.screen().getByText("Leaf text"));
    for (const [name, reason] of [
      ["Branch", "Branch cannot be inside Leaf: Branch contains Leaf."],
      ["Leaf", "Leaf cannot be inside itself."],
      ["Twig", "It is not exported. Copy one of its uses and paste it here."],
    ]) {
      const option = page.getByRole("option", { name: new RegExp(`^${name}`) });
      await expect(async () => {
        await page.keyboard.press("/");
        await page
          .getByRole("combobox", { name: "Find a component" })
          .fill(name);
        const text = (await option.isVisible()) && (await option.innerText());
        await page.keyboard.press("Escape");
        expect(text).toContain(reason);
      }).toPass({ timeout: 60_000 });
    }
  });
});

test.describe("while the types are read", () => {
  test.use({
    source,
    types: true,
    files: { "outer.tsx": outer, "inner.tsx": inner },
  });

  test("a copy from before knows what it contains", async ({
    studio,
    page,
  }) => {
    // Nothing tells this page about the app until the test does.
    let tell = () => {};
    const told = new Promise<void>((resolve) => (tell = resolve));
    const nothing = {
      ...{ project: { components: [], aliases: [] }, tailwind: false },
      notices: [],
    };
    let asked = 0;
    await page.route("**/__nox/app", async (route) => {
      if (!asked++) return route.fulfill({ json: nothing });
      await told;
      await route.continue();
    });
    // The dev server has read them, so it has no news to push.
    await expect
      .poll(
        async () =>
          JSON.stringify(
            await (
              await page.request.get(new URL("/__nox/app", page.url()).href)
            ).json(),
          ),
        { timeout: 60_000 },
      )
      .toContain("#Outer");
    await page.reload();
    await studio.loaded();
    await studio.selectLayer(2);
    await page.keyboard.press("ControlOrMeta+c");
    tell();
    await studio.selectLayer(3);
    await studio.button("Edit component").click();
    await expect(bar(page)).toContainText("Inner");
    await studio.loaded();
    const option = page.getByRole("option", { name: /^Outer/ });
    await expect(async () => {
      await page.keyboard.press("/");
      await page
        .getByRole("combobox", { name: "Find a component" })
        .fill("Outer");
      const found = await option.isVisible();
      await page.keyboard.press("Escape");
      expect(found).toBe(true);
    }).toPass({ timeout: 30_000 });
    await studio.click(studio.screen().getByText("Inner text"));
    await page.keyboard.press("ControlOrMeta+v");
    await expect(
      page.getByText("Outer cannot be inside Inner: Outer contains Inner."),
    ).toBeVisible();
    expect(readFileSync(beside(studio, "inner.tsx"), "utf8")).toBe(inner);
  });
});

test.describe("with a loop in the files", () => {
  test.use({
    source,
    files: { "outer.tsx": outer, "inner.tsx": endless },
    logs: /./,
  });

  test("Studio opens, says so, and shows the screen once it is gone", async ({
    studio,
    page,
  }) => {
    await expect(problem(page)).toContainText(
      /(Outer|Inner) renders itself without end: /,
    );
    // Nothing hangs.
    await studio.selectLayer(1);
    await expect(
      page.getByRole("textbox", { name: "Text", exact: true }),
    ).toHaveValue("Above");
    writeFileSync(beside(studio, "inner.tsx"), inner);
    await expect(problem(page)).toHaveCount(0);
    await expect(studio.screen().getByText("Inner text")).toHaveCount(2);
  });
});

test.describe("without a loop yet", () => {
  test.use({
    source,
    files: { "outer.tsx": outer, "inner.tsx": inner },
    logs: /./,
  });

  test("a loop that another program writes leaves the last version there", async ({
    studio,
    page,
  }) => {
    await expect(studio.screen().getByText("Inner text")).toHaveCount(2);
    writeFileSync(beside(studio, "inner.tsx"), endless);
    await expect(problem(page)).toContainText("renders itself without end");
    await expect(studio.screen().getByText("Inner text")).toHaveCount(2);
    // The use that starts it can be removed right here.
    await studio.selectLayer(2);
    await page.keyboard.press("Delete");
    await expect(studio.layers()).toHaveCount(3);
    await studio.selectLayer(2);
    await page.keyboard.press("Delete");
    await expect(problem(page)).toHaveCount(0);
    await expect(studio.screen().getByText("Above")).toBeVisible();
  });

  test("one that has itself in it is told from several", async ({
    studio,
    page,
  }) => {
    await expect(studio.screen().getByText("Inner text")).toHaveCount(2);
    writeFileSync(
      beside(studio, "inner.tsx"),
      inner.replace("    </Stack>", "      <Inner />\n    </Stack>"),
    );
    await expect(problem(page)).toContainText(
      "Inner renders itself without end. Remove it from its own content.",
    );
    writeFileSync(beside(studio, "inner.tsx"), inner);
    await expect(problem(page)).toHaveCount(0);
  });

  test("what is told about a component leaves the way out of it free", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(3);
    await studio.button("Edit component").click();
    await expect(bar(page)).toContainText("Inner");
    await studio.loaded();
    writeFileSync(beside(studio, "inner.tsx"), endless);
    await expect(problem(page)).toContainText("renders itself without end");
    await expectApart(page);
    await page.getByRole("button", { name: "Close component" }).click();
    await expect(bar(page)).toHaveCount(0);
  });
});
