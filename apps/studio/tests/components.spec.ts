import { expect, test } from "./studio";

test.describe("components of the app", () => {
  test.use({
    source: `import { Box, Stack, Text } from "@lesomnus/nox";
import type { ReactNode } from "react";
function Panel({ children }: { children: ReactNode }) {
  return (
    <Box padding={16} background="#232427">
      {children}
    </Box>
  );
}
function Pair() {
  return (
    <>
      <Text>Left</Text>
      <Text>Right</Text>
    </>
  );
}
export default function Screen() {
  return (
    <Stack padding={20} gap={12} width={360}>
      <Panel>
        <Text>Inside</Text>
      </Panel>
      <Pair />
      <Text>Last</Text>
    </Stack>
  );
}
`,
  });
  test("are selected on the canvas and hold what they show", async ({
    studio,
    page,
  }) => {
    const row = (name: string) =>
      studio.layers().filter({ has: page.getByText(name, { exact: true }) });
    await studio.click(studio.screen().getByText("Inside"));
    await expect(row("Panel")).toHaveAttribute("aria-selected", "true");
    await studio.click(studio.screen().getByText("Inside"), { clickCount: 2 });
    await expect(row("Inside")).toHaveAttribute("aria-selected", "true");
    // A component without an element around its elements covers all of them.
    await studio.click(studio.screen().getByText("Right"));
    await expect(row("Pair")).toHaveAttribute("aria-selected", "true");
    const outline = (await studio.selection().boundingBox())!;
    const left = await studio.box(studio.screen().getByText("Left"));
    const right = await studio.box(studio.screen().getByText("Right"));
    expect(outline.y).toBeLessThan(left.y + 2);
    expect(outline.y + outline.height).toBeGreaterThan(
      right.y + right.height - 2,
    );
    const before = studio.read();
    await page.keyboard.press("Control+BracketRight");
    await studio.saved(
      before.replace(
        "      <Pair />\n      <Text>Last</Text>\n",
        "      <Text>Last</Text>\n      <Pair />\n",
      ),
    );
    await page.keyboard.press("Delete");
    await expect.poll(studio.read).not.toContain("<Pair />");
  });
});

test.describe("a duplicate ID", () => {
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";
export default () => (
  <Stack padding={20}>
    <Text id="total">One</Text>
    <Text id="total">Two</Text>
  </Stack>
);
`,
  });
  test("is an issue that one click fixes", async ({ studio, page }) => {
    const before = studio.read();
    await page.getByRole("button", { name: "1 Issue" }).click();
    const message = 'The id "total" is already used on line 4.';
    await page.getByRole("button", { name: `${message} line 5` }).click();
    await expect(studio.layers().nth(2)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.getByRole("button", { name: `Fix: ${message}` }).click();
    await studio.saved(before.replace('id="total">Two', 'id="total-2">Two'));
    await expect(page.getByText(message)).toHaveCount(0);
  });
});

test.describe("a layer that code places", () => {
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";
export default () => {
  const title = <Text>Title</Text>;
  return <Stack padding={20}>{title}<Text>Body</Text></Stack>;
};
`,
  });
  test("says what decides about it", async ({ studio, page }) => {
    await studio.layers().filter({ hasText: "Title" }).click();
    await expect(
      page.getByRole("button", { name: "Stored in title (line 3)" }),
    ).toBeVisible();
    await page.keyboard.press("Delete");
    await expect(page.getByRole("status")).toContainText(
      "stored in title (line 3)",
    );
  });
});

test.describe("copies with static lists", () => {
  test.use({
    source: `import { Grid, Stack, Text } from "@lesomnus/nox";
export default () => (
  <Stack padding={20} gap={8}>
    <Grid columns={["1fr", "2fr"]} below={{ width: 480, columns: 1 }}>
      <Text>A</Text>
    </Grid>
  </Stack>
);
`,
  });
  test("are not taken for code", async ({ studio, page }) => {
    const before = studio.read();
    await studio.selectLayer(1);
    await studio.page.locator(".viewport").focus();
    await page.keyboard.press("Control+x");
    await expect.poll(studio.read).not.toContain("<Grid");
    await expect(studio.layers()).toHaveCount(1);
    await page.keyboard.press("Control+v");
    // The import went and came back with the Grid.
    await studio.saved(before.replace("Grid, Stack", "Stack, Grid"));
  });
});
