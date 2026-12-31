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
/** The buttons of the marks. */
const notesOf = (page: Page) =>
  page.locator('.overlay button[aria-label^="At "]');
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

  await notesOf(page).click();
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

test.describe("a long word and several layers", () => {
  const word = "Donaudampfschifffahrtsgesellschaftskapitaensmuetzenabzeichen";
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";

export default function Fit() {
  return (
    <Stack padding={16} style={{ gap: 14 }}>
      <Text>Above</Text>
      <Text>${word}</Text>
      <Stack direction="row" gap={8}>
        <Text>Beside</Text>
        <Text style={{ width: 20, whiteSpace: "nowrap" }}>Visa Mastercard</Text>
      </Stack>
      {["One", "Two"].map((name) => (
        <Text key={name} style={{ width: 12, whiteSpace: "nowrap" }}>
          {name} of them
        </Text>
      ))}
    </Stack>
  );
}
`,
  });

  test("the buttons of the marks cover no text", async ({ studio, page }) => {
    await compare(studio, page);
    const notes = notesOf(page);
    // The word at two widths, and the other three at all of them.
    await expect(notes).toHaveCount(3 * 3 + 1);
    const frames = await Promise.all(
      [0, 1, 2].map(
        async (i) => (await page.locator(".art").nth(i).boundingBox())!,
      ),
    );
    const boxes = await Promise.all(
      (await notes.all()).map(async (note) => (await note.boundingBox())!),
    );
    for (const box of boxes) {
      for (const frame of frames)
        expect(
          box.x + box.width <= frame.x || box.x >= frame.x + frame.width,
        ).toBe(true);
      // Nor each other.
      expect(
        boxes.filter(
          (b) => b.x === box.x && Math.abs(b.y - box.y) < box.height,
        ),
      ).toHaveLength(1);
    }
    // Next to its row of the list.
    const rows = page.locator(".layout-mark");
    const last = (await rows.last().boundingBox())!;
    expect(boxes.some((b) => Math.abs(b.y - last.y) < 2 * b.height)).toBe(true);
  });

  test("the rows of Tidy stay in the panel with their buttons", async ({
    studio,
    page,
  }) => {
    await compare(studio, page);
    const tidy = page.getByRole("region", { name: "Tidy" });
    await expect(notesOf(page).first()).toBeVisible();
    await tidy.getByRole("button", { name: /^Tidy · / }).click();
    const list = tidy.locator(".tidy-list");
    await expect(list).toContainText(word);
    expect(
      await list.evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(0);
    const room = (await list.boundingBox())!;
    const buttons = await list.locator(".tidy-act").all();
    expect(buttons.length).toBeGreaterThan(3);
    for (const button of buttons) {
      const box = (await button.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(room.x);
      expect(box.x + box.width).toBeLessThanOrEqual(room.x + room.width);
    }
  });
});

test.describe("the bottom", () => {
  const lines = "one line two line three line four line five line six line";
  const page_ = (
    style: string,
    inner: string,
  ) => `export default function Page() {
  return (
    <main style={{ ${style} }}>
      ${inner}
    </main>
  );
}
`;
  const shell = `height: "100vh", overflow: "hidden"`;
  test.use({
    source: page_(
      "padding: 16",
      `<p style={{ height: 20, width: 120 }}>${lines}</p>`,
    ),
  });

  test("a text that runs out of its box or of a page that does not scroll is an issue", async ({
    studio,
    page,
  }) => {
    const list = page.locator(".issues");
    await issues(page).click();
    await expect(list).toContainText("does not fit into the room that it has");
    await studio.writeOutside(
      page_(
        shell,
        `<div style={{ height: 780 }} />\n      <p style={{ width: 120 }}>${lines}</p>`,
      ),
    );
    await expect(list).toContainText(
      "goes on past the bottom edge, where it is cut off.",
    );
    await expect(notesOf(page)).toHaveCount(1);
    // What scrolls, is clipped inside of the page or waits below it is there on purpose.
    await studio.writeOutside(
      page_(
        shell,
        `<div style={{ height: 700, overflow: "auto" }}>
        <div style={{ height: 900 }} />
        <p>${lines}</p>
      </div>
      <p style={{ height: 20, width: 120, overflow: "hidden" }}>${lines}</p>
      <p style={{ position: "fixed", top: "100%" }}>${lines}</p>
      <p style={{ height: 20, lineHeight: 1 }}>Low</p>`,
      ),
    );
    await expect(issues(page)).toHaveText("Issues");
  });
});

test.describe("beside the page", () => {
  const beside = (look: string) => `import { Stack, Text } from "@lesomnus/nox";

export default function Card() {
  return (
    <Stack padding={16} style={{ position: "relative" }}>
      <Text>Visa</Text>
      <div style={{ position: "absolute", top: 0, right: -8, width: 24, height: ${look} }} />
    </Stack>
  );
}
`;
  test.use({ source: beside("40") });
  test("a place to grab that nobody sees is not cut off, but one that is seen is", async ({
    studio,
    page,
  }) => {
    await compare(studio, page);
    await expect(issues(page)).toHaveText("Issues");
    studio.write(beside('30, background: "red"'));
    // One for each width.
    await expect(issues(page)).toHaveText("3Issues");
    studio.write(beside("40"));
    await expect(issues(page)).toHaveText("Issues");
  });
});
