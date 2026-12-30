import type { Page } from "@playwright/test";
import type { TailwindTheme } from "../src/state/tailwind";
import { expect, test, type Studio } from "./studio";

const source = `import { Box, Stack, Text } from "@lesomnus/nox";

export default function Page() {
  return (
    <Stack gap={16} padding={24}>
      <Box background="surface" radius={8} padding={16}>
        <Text>Card</Text>
      </Box>
      <p style={{ fontSize: 14 }}>Plain</p>
    </Stack>
  );
}
`;
test.use({ source });

/** The app has Tailwind with these classes. */
const withTailwind = async (studio: Studio) => {
  const theme: TailwindTheme = {
    ...{ step: 4, spacing: {}, sizes: {}, text: { sm: 14 }, weights: {} },
    colors: { "red-500": "#ef4444", white: "#ffffff" },
    radius: { DEFAULT: 4, md: 6 },
    shadows: { md: "0 4px 6px rgb(0 0 0 / 0.1)" },
  };
  await studio.page.route("**/__nox/app", (route) =>
    route.fulfill({
      json: {
        project: { components: [], aliases: [] },
        ...{ tailwind: true, utilities: theme, notices: [] },
      },
    }),
  );
  await studio.page.reload();
  await studio.loaded();
};
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const select = (studio: Studio, name: string) =>
  studio.layers().filter({ hasText: name }).first().click();
const fill = async (studio: Studio, name: string, value: string) => {
  await studio.field(name).fill(value);
  await studio.field(name).press("Enter");
};

test("the look of a primitive goes to its properties, and the rest to its style", async ({
  studio,
  page,
}) => {
  await select(studio, "Box");
  // A token of the theme, with the color that it has on the screen.
  await studio.button("Choose background").click();
  const raised = studio.button("Background raised");
  await expect(raised).toHaveAttribute("title", /^raised, #[0-9a-f]{6}/);
  await shot(page, "tokens");
  await raised.click();
  await page.keyboard.press("Escape");
  let now = source.replace('"surface"', '"raised"');
  await studio.saved(now);

  const border = page.getByRole("textbox", { name: "Border", exact: true });
  await border.fill("line");
  await border.press("Enter");
  now = now.replace(" radius={8}", ' border="line" radius={8}');
  await expect.poll(studio.read).toContain('border="line"');
  await fill(studio, "border width", "2");
  await expect
    .poll(studio.read)
    .toContain('border="2px solid var(--ui-shade-48)"');
  // Another color keeps the width.
  await studio.button("Choose border").click();
  await studio.button("Border brand").click();
  await page.keyboard.press("Escape");
  await expect
    .poll(studio.read)
    .toContain('border="2px solid var(--ui-brand-color)"');

  await page.getByRole("radio", { name: "Each corner" }).click();
  await fill(studio, "radius top left", "0");
  await expect.poll(studio.read).toContain('radius="0 8px 8px"');

  // The component has no property for these.
  await fill(studio, "style opacity", "50");
  await expect.poll(studio.read).toContain("style={{ opacity: 0.5 }}");
  await studio.choose("style boxShadow", "Medium");
  await expect.poll(studio.read).toContain('"0 4px 12px rgb(0 0 0 / 0.25)"');
  await fill(studio, "style boxShadow blur", "20");
  await expect.poll(studio.read).toContain('"0 4px 20px rgb(0 0 0 / 0.25)"');
  const box = studio.screen().getByText("Card").locator("..");
  await expect(box).toHaveCSS("opacity", "0.5");
  await expect(box).toHaveCSS("border-radius", "0px 8px 8px");
  await shot(page, "primitive");
});

test("Escape in Properties closes the colors and keeps the selection", async ({
  studio,
  page,
}) => {
  await select(studio, "Box");
  const chosen = page.locator('[role="treeitem"][aria-selected="true"]');
  const choose = studio.button("Choose background");
  await choose.click();
  await studio.button("Background raised").click();
  await page.keyboard.press("Escape");
  await expect(choose).toHaveAttribute("aria-expanded", "false");
  await expect(choose).toBeFocused();
  await page.keyboard.press("Escape");
  await studio.saved(source.replace('"surface"', '"raised"'));
  await expect(chosen).toContainText("Box");
});

test("an element shows what it has from elsewhere, and says the rest in its style", async ({
  studio,
  page,
}) => {
  await select(studio, "Plain");
  const color = page.getByRole("textbox", { name: "Color", exact: true });
  await expect(color).toHaveValue("");
  await expect(color).toHaveAttribute("placeholder", /^#[0-9a-f]{6}$/);
  await expect(studio.field("opacity")).toHaveAttribute("placeholder", "100");
  await studio.button("More typography properties").click();
  await expect(studio.field("lineHeight")).toHaveAttribute(
    "placeholder",
    /^[\d.]+$|Normal/,
  );
  await expect(page.getByRole("region", { name: "Size" })).not.toContainText(
    "Border",
  );
  await shot(page, "inherited");
  await studio.button("Choose color").click();
  await studio.button("Color muted").click();
  await page.keyboard.press("Escape");
  let now = source.replace(
    "fontSize: 14 ",
    'fontSize: 14, color: "var(--ui-muted)" ',
  );
  await studio.saved(now);
  await expect(color).toHaveValue("muted");
  await fill(studio, "borderRadius", "6");
  now = now.replace('muted)" }', 'muted)", borderRadius: 6 }');
  await expect.poll(studio.read).toContain("borderRadius: 6");
  await studio.button("Undo").click();
  await studio.button("Undo").click();
  await studio.saved(source);
});

test("a class is the place for it if the app has Tailwind", async ({
  studio,
}) => {
  await withTailwind(studio);
  await select(studio, "Box");
  await studio.choose("style boxShadow", "md");
  // The property stays the first choice, and the class is for what has none.
  await fill(studio, "radius", "4");
  await expect.poll(studio.read).toContain("radius={4}");
  await expect.poll(studio.read).toContain('className="shadow-md"');
  // An element that says things with `style` goes on that way.
  await select(studio, "Plain");
  await fill(studio, "borderRadius", "6");
  await expect.poll(studio.read).toContain("borderRadius: 6");
});

test("a handle in a corner rounds it on the canvas", async ({
  studio,
  page,
}) => {
  const big = source.replace("padding={16}", "padding={16} height={120}");
  await studio.writeOutside(big);
  await select(studio, "Box");
  const box = studio.screen().getByText("Card").locator("..");
  const handle = studio.button("Radius top left");
  const drag = async (by: number) => {
    const at = (await handle.boundingBox())!;
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + by / 2, y + by / 2, { steps: 4 });
    await page.mouse.move(x + by, y + by, { steps: 4 });
  };
  await drag(12);
  // The page follows, and the file waits for the end.
  await expect(box).toHaveCSS("border-radius", "20px");
  expect(studio.read()).toBe(big);
  await shot(page, "radius");
  await page.mouse.up();
  const round = big.replace("radius={8}", "radius={20}");
  await studio.saved(round);
  await expect(box).toHaveCSS("border-radius", "20px");
  // Alone with Alt.
  await page.keyboard.down("Alt");
  await drag(-20);
  await expect(box).toHaveCSS("border-radius", "0px 20px 20px");
  await page.mouse.up();
  await page.keyboard.up("Alt");
  const cut = big.replace("radius={8}", 'radius="0 20px 20px"');
  await studio.saved(cut);
  // Escape takes it back.
  await drag(10);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await studio.saved(cut);
  await studio.button("Undo").click();
  await studio.saved(round);

  // An element of HTML with nothing to round has no handles.
  await select(studio, "Plain");
  await expect(handle).toHaveCount(0);
  // With an edge it has them, and the radius goes to its style.
  const edged = round.replace(
    "{{ fontSize: 14 }}",
    '{{ height: 80, border: "1px solid" }}',
  );
  await studio.writeOutside(edged);
  await select(studio, "Plain");
  await drag(10);
  await page.mouse.up();
  await studio.saved(edged.replace('solid" }}', 'solid", borderRadius: 10 }}'));
});

test("a part that is typed while the rest is being saved keeps the rest", async ({
  studio,
  page,
}) => {
  await select(studio, "Box");
  const border = page.getByRole("textbox", { name: "Border", exact: true });
  const width = studio.field("border width");
  // The answer takes a while, and the file is newer when the width is entered.
  await border.fill("line");
  await border.press("Enter");
  await width.fill("2");
  await expect.poll(studio.read).toContain('border="line"');
  await page.waitForTimeout(500);
  await width.press("Enter");
  await expect
    .poll(studio.read)
    .toContain('border="2px solid var(--ui-shade-48)"');
});

test("a class that is typed while another one is being saved keeps that one", async ({
  studio,
  page,
}) => {
  await withTailwind(studio);
  await select(studio, "Box");
  const opacity = studio.field("style opacity");
  await studio.choose("style boxShadow", "md");
  await opacity.fill("50");
  await expect.poll(studio.read).toContain('className="shadow-md"');
  // The file is newer now than when somebody began to type.
  await page.waitForTimeout(500);
  await opacity.press("Enter");
  await expect.poll(studio.read).toContain('className="shadow-md opacity-50"');
});

test.describe("with an assistant", () => {
  test.use({ agent: "scripted" });
  test("the handles for the corners are clear of the button that asks", async ({
    studio,
    page,
  }) => {
    const small = source.replace(
      "padding={16}",
      "padding={16} width={140} height={60}",
    );
    await studio.writeOutside(small);
    await select(studio, "Box");
    const ask = studio.button("Ask the assistant about this");
    const box = (await ask.boundingBox())!;
    for (const corner of ["top left", "top right", "bottom left"]) {
      await expect(studio.button(`Radius ${corner}`)).toBeVisible();
    }
    const handle = (await studio.button("Radius bottom right").boundingBox())!;
    expect(handle.y + handle.height).toBeLessThan(box.y);
    await shot(page, "radius-ask");
    // The request is over the canvas, and both work.
    await ask.click();
    await expect(
      page.getByRole("textbox", { name: "Ask about the selection" }),
    ).toBeFocused();
    await shot(page, "radius-ask-open");
  });
});
