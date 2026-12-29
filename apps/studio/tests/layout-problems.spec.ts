import type { Page } from "@playwright/test";
import { expect, test, type Studio } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";

export default function Card() {
  return (
    <Stack padding={16}>
      <Stack direction="row" gap={12}>
        <Text style={{ flex: "1 1 0", minWidth: 0, overflowWrap: "anywhere" }}>
          Visa
        </Text>
        <Text style={{ flex: "0 0 270px" }}>Expires in April</Text>
      </Stack>
    </Stack>
  );
}
`;
test.use({ source });

const issues = (page: Page) =>
  page.locator(".docked").getByRole("button", { name: /Issue/ });
const compare = async (studio: Studio, page: Page) => {
  await page
    .getByRole("toolbar", { name: "Studio" })
    .getByRole("button", { name: "Compare widths" })
    .click();
  await expect(page.locator(".art")).toHaveCount(3);
  await studio.loaded();
};
const message = "At 320 px, “Visa” breaks in the middle of the word.";

test("a word that breaks at one of the widths is an issue with a mark there", async ({
  studio,
  page,
}) => {
  const mark = page.locator(".layout-mark");
  await expect(issues(page)).toHaveText("Issues");
  await compare(studio, page);
  await expect(issues(page)).toHaveText("1Issue");
  // Only in that frame, and on the text.
  await expect(mark).toHaveCount(1);
  const at = (await mark.boundingBox())!;
  const text = await studio.box(studio.node(2, 0));
  expect(at.x).toBeCloseTo(text.x, 0);
  expect(at.y).toBeCloseTo(text.y, 0);

  const tidy = page.getByRole("region", { name: "Tidy" });
  await tidy.getByRole("button", { name: /^Tidy · / }).click();
  const group = tidy.getByRole("group", { name: "Does not fit at a width" });
  await expect(group).toContainText(message);

  await mark.getByRole("button", { name: message }).click();
  await expect(page.locator(".art").first()).toHaveAttribute(
    "data-active",
    "true",
  );
  await expect(studio.layers().nth(2)).toHaveAttribute("aria-selected", "true");
  const list = page.locator(".issues");
  await expect(list).toContainText(message);

  // It goes once there is room.
  await studio.writeOutside(source.replace("270px", "120px"));
  await expect(issues(page)).toHaveText("Issues");
  await expect(mark).toHaveCount(0);
  await expect(group).toHaveCount(0);
});

test("the width of a single frame counts as well", async ({ studio, page }) => {
  const bar = page.getByRole("toolbar", { name: "Studio" });
  await bar.getByRole("radio", { name: "320" }).check();
  await studio.loaded();
  await expect(issues(page)).toHaveText("1Issue");
  await bar.getByRole("radio", { name: "960" }).check();
  await expect(issues(page)).toHaveText("Issues");
  // The group is for widths next to each other.
  await expect(
    page.getByRole("group", { name: "Does not fit at a width" }),
  ).toHaveCount(0);
});

test.describe("rows of a list", () => {
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";

export default function Names() {
  return (
    <Stack padding={16}>
      {["Al", "Extraordinarily"].map((name) => (
        <Text key={name} style={{ width: 60, overflowWrap: "anywhere" }}>
          {name}
        </Text>
      ))}
    </Stack>
  );
}
`,
  });
  test("the mark is on the row that breaks", async ({ studio, page }) => {
    const mark = page.locator(".layout-mark");
    await expect(mark).toHaveCount(1);
    const second = await studio.box(studio.node(1).nth(1));
    expect((await mark.boundingBox())!.y).toBeCloseTo(second.y, 0);
  });
});

test.describe("something wider than its frame", () => {
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";

export default function Banner() {
  return (
    <Stack padding={24}>
      <Text style={{ width: 700, height: 90 }}>Wide</Text>
    </Stack>
  );
}
`,
  });
  test("has its outline in the frame, and its handles where it ends", async ({
    studio,
    page,
  }) => {
    await compare(studio, page);
    const frame = (await page.locator(".art").nth(1).boundingBox())!;
    await studio.selectLayer(1);
    await expect(page.locator(".art").nth(1)).toHaveAttribute(
      "data-active",
      "true",
    );
    const outline = (await studio.selection().boundingBox())!;
    expect(outline.x + outline.width).toBeCloseTo(frame.x + frame.width, 0);
    const handles = (await page.locator(".handles").boundingBox())!;
    const text = await studio.box(studio.node(1));
    expect(handles.width).toBeCloseTo(text.width, 0);
    expect(handles.width).toBeGreaterThan(outline.width + 20);
    // What it does to the frame is an issue at the two that are too narrow.
    await expect(issues(page)).toHaveText("2Issues");
  });
});
