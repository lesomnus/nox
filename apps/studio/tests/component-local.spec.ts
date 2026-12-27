import type { Page } from "@playwright/test";
import { expect, test, type Studio } from "./studio";

const source = `import { Button, Divider, Stack, Text } from "@lesomnus/nox";
import type { ComponentProps, ReactNode } from "react";

function Plain({
  look = "solid",
  off,
  hint = "Hint",
  children,
}: {
  look?: ComponentProps<typeof Button>["variant"];
  off?: ComponentProps<typeof Button>["disabled"];
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <Stack gap={4} padding={16}>
      <Text>{hint}</Text>
      <Button type="button" variant={look} disabled={off}>
        Press
      </Button>
      {children}
    </Stack>
  );
}

export default function Screen() {
  return (
    <Stack padding={20} gap={12} width={360}>
      <Text>Loose</Text>
      <Plain />
      <Divider />
    </Stack>
  );
}
`;
test.use({ source, types: true });

const look = (page: Page) =>
  page.getByRole("combobox", { name: "Look", exact: true });
/** The types of the app come a moment after Studio started. */
async function plain(studio: Studio) {
  await studio.selectLayer(2);
  await expect(look(studio.page)).toBeVisible({ timeout: 60_000 });
}

test("a use has all properties of a component of the same file", async ({
  studio,
  page,
}) => {
  await plain(studio);
  await studio.choose("look", "outline");
  let now = source.replace("<Plain />", '<Plain look="outline" />');
  await studio.saved(now);
  // Its text is where that of any other component is.
  await page.getByRole("textbox", { name: "hint" }).fill("Mine");
  await page.keyboard.press("Enter");
  now = now.replace('look="outline"', 'look="outline" hint="Mine"');
  await studio.saved(now);
  await expect(studio.screen().getByText("Mine")).toBeVisible();
  await page.getByRole("checkbox", { name: "Off" }).click();
  await studio.saved(now.replace('look="outline"', 'look="outline" off'));
  await expect(
    studio.screen().getByRole("button", { name: "Press" }),
  ).toBeDisabled();
});

test("a component of the same file takes something inside", async ({
  studio,
  page,
}) => {
  await plain(studio);
  const undo = async () => {
    await page.locator(".viewport").focus();
    await page.keyboard.press("ControlOrMeta+z");
    await studio.saved(source);
    await studio.loaded();
  };
  const holding = (inside: string) =>
    source.replace("<Plain />", `<Plain>\n        ${inside}\n      </Plain>`);
  const moved = holding("<Text>Loose</Text>").replace(
    "gap={12} width={360}>\n      <Text>Loose</Text>\n",
    "gap={12} width={360}>\n",
  );

  await page.keyboard.press("/");
  await page
    .getByRole("combobox", { name: "Find a component" })
    .fill("divider");
  await page.keyboard.press("Enter");
  await studio.saved(holding("<Divider />"));
  await undo();

  await studio.selectLayer(1);
  await page.keyboard.press("ControlOrMeta+c");
  await studio.selectLayer(2);
  await page.keyboard.press("ControlOrMeta+v");
  await studio.saved(holding("<Text>Loose</Text>"));
  await undo();

  const row = async (index: number) =>
    (await studio.layers().nth(index).boundingBox())!;
  const [from, to] = [await row(1), await row(2)];
  await page.mouse.move(from.x + 90, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 90, to.y + to.height / 2, { steps: 5 });
  await page.mouse.up();
  await studio.saved(moved);
  await undo();

  // On the canvas with Ctrl, and by holding still.
  for (const key of ["Control", undefined]) {
    const loose = studio.screen().getByText("Loose");
    await studio.click(loose);
    const start = await studio.center(loose);
    const end = await studio.center(studio.screen().getByText("Hint"));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    if (key) await page.keyboard.down(key);
    await page.mouse.move(end.x + 60, end.y, { steps: 5 });
    await expect(page.locator(".drop-target")).toBeVisible();
    await page.mouse.up();
    if (key) await page.keyboard.up(key);
    await studio.saved(moved);
    await undo();
  }
});

test.describe("before the types of the app are read", () => {
  test.use({ types: false });

  test("a component takes what its source says", async ({ studio, page }) => {
    await studio.selectLayer(2);
    await page.keyboard.press("/");
    await page
      .getByRole("combobox", { name: "Find a component" })
      .fill("divider");
    await page.keyboard.press("Enter");
    const inside = "<Plain>\n        <Divider />\n      </Plain>";
    await studio.saved(source.replace("<Plain />", inside));
  });
});
