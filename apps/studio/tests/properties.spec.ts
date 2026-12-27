import { expect, laidOut, profile, test } from "./studio";

test("direction, wrap and variant write one property each", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await page.getByRole("radio", { name: "Row", exact: true }).check();
  const before = ['direction="row"', "width={420}", "gap={16}"];
  const after = ["padding={24}", 'background="#232427"'];
  await studio.saved(laidOut(...before, ...after));
  await studio.button("Wrap").click();
  await studio.saved(laidOut(...before, "wrap", ...after));
  await expect(studio.node(0)).toHaveCSS("flex-wrap", "wrap");
});

test("the alignment grid sets both axes as one undo step", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  // In a column, vertical position is justify and horizontal is align.
  await page.getByRole("radio", { name: "Align bottom center" }).click();
  await studio.saved(
    laidOut(
      "width={420}",
      "gap={16}",
      'align="center"',
      'justify="end"',
      "padding={24}",
      'background="#232427"',
    ),
  );
  await expect(
    page.getByRole("radio", { name: "Align bottom center" }),
  ).toBeChecked();
  await page.keyboard.press("Control+z");
  await studio.saved(profile);
  await expect(studio.button("Undo")).toBeDisabled();
});

test("text can be edited on the canvas and in the inspector", async ({
  studio,
  page,
}) => {
  const text = await studio.center(studio.node(3));
  await page.mouse.click(text.x, text.y);
  await page.mouse.dblclick(text.x, text.y);
  const editor = page.getByLabel("Edit Text text");
  await expect(editor).toBeFocused();
  await editor.fill("Engineer");
  await editor.press("Enter");
  const edited = profile.replace("Designer", "Engineer");
  await studio.saved(edited);
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("Writer");
  await page.getByRole("textbox", { name: "Text", exact: true }).press("Enter");
  await studio.saved(edited.replace("Engineer", "Writer"));
});

test.describe("values from code", () => {
  test.use({ source: profile.replace("gap={16}", "gap={following ? 4 : 16}") });
  test("are read-only and link to their line", async ({ studio, page }) => {
    await studio.selectLayer(0);
    await expect(studio.field("gap")).toHaveCount(0);
    await expect(studio.layers().first().getByRole("img")).toHaveAttribute(
      "aria-label",
      "Set in code: gap",
    );
    const locked = page.getByRole("button", {
      name: "gap is set in code, line 6",
    });
    await expect(locked).toContainText("{following ? 4 : 16}");
    await locked.click();
    const code = page.getByRole("region", { name: "Bottom panel" });
    await expect(code.locator('[data-selected="true"]')).toHaveCount(5);
    await code.locator('[data-line="8"]').click();
    await expect(studio.layers().nth(3)).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

test.describe("the defaults of components of the app", () => {
  const parts = `import { Text } from "@lesomnus/nox";
import { SIZE } from "./size";

const NOTE = "from a const";
const pick = () => "loud" as const;

export function Meter({ note = NOTE, ratio = 1 / 2, size = SIZE, tone = pick() }: {
  note?: string;
  ratio?: number;
  size?: number;
  tone?: "calm" | "loud";
}) {
  return <Text>{note} {ratio} {size} {tone}</Text>;
}
export function Old(props: { live?: boolean; label?: string; on?: boolean }) {
  const { live = true, label = "Old label", on = Date.now() > 0 } = props;
  return <Text>{label} {live ? "live" : "dead"} {on ? "on" : "off"}</Text>;
}
`;
  const source = (old = "<Old />") => `import { Stack } from "@lesomnus/nox";
import { Meter, Old } from "./parts";

function Local(props: { count?: number }) {
  const { count = 2 * 3 } = props;
  return <p>{count}</p>;
}

export default function Screen() {
  return (
    <Stack gap={8}>
      <Meter />
      ${old}
      <Local />
    </Stack>
  );
}
`;
  test.use({
    source: source(),
    files: { "parts.tsx": parts, "size.ts": "export const SIZE = 9;\n" },
    types: true,
  });
  test("are what the code says, or that code says it", async ({
    studio,
    page,
  }) => {
    test.setTimeout(120_000);
    await studio.selectLayer(1);
    const text = (name: string) =>
      page.getByRole("textbox", { name, exact: true });
    await expect(text("Note")).toHaveAttribute("placeholder", "from a const", {
      timeout: 60_000,
    });
    await expect(studio.field("ratio")).toHaveAttribute("placeholder", "0.5");
    await expect(studio.field("size")).toHaveAttribute("placeholder", "9");
    await expect(
      page.getByRole("combobox", { name: "Tone", exact: true }),
    ).toHaveText("Set in code");
    await studio.selectLayer(3);
    await expect(studio.field("count")).toHaveAttribute("placeholder", "6");
    await studio.selectLayer(2);
    await expect(text("Label")).toHaveAttribute("placeholder", "Old label");
    const box = (name: string) =>
      page.getByRole("checkbox", { name, exact: true });
    await expect(box("On")).toBeChecked({ indeterminate: true });
    await expect(page.getByText("Set in code")).toBeVisible();
    await expect(box("Live")).toBeChecked();
    await box("Live").click();
    await studio.saved(source("<Old live={false} />"));
    await expect(studio.screen().getByText("dead")).toBeVisible();
  });
});
