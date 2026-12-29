import type { Page } from "@playwright/test";
import { expect, test } from "./studio";

test.use({
  source: `import { Button, Stack, Text } from "@lesomnus/nox";

const Name = ({ kind = "plain" }: { kind?: "plain" | "loud" }) => (
  <p>{kind === "loud" ? "LOUD" : "quiet"}</p>
);

export default function Card() {
  return (
    <Stack direction="row" width={420} gap={16}>
      <Text>Lin Park</Text>
      <Button type="button">Follow</Button>
      <Text>
        Joined in <b>May</b> with friends
      </Text>
      <Name />
    </Stack>
  );
}
`,
});

/** Keeps edits from the server, until they go on or fail. */
async function hold(page: Page) {
  let answer: (goesOn: boolean) => void;
  const waiting = new Promise<boolean>((resolve) => (answer = resolve));
  await page.route("**/__nox/server/v1/rpc", async (route) => {
    const { op, requestId } = route.request().postDataJSON();
    if (op !== "task.run" || (await waiting)) return route.continue();
    await route.fulfill({
      json: {
        ok: false,
        requestId,
        epoch: "test",
        seq: 0,
        error: { code: "edit_rejected", message: "Not today." },
      },
    });
  });
  return answer!;
}

test("the canvas shows a choice before the file has it", async ({
  studio,
  page,
}) => {
  const before = studio.read();
  const goOn = await hold(page);
  await studio.selectLayer(1);
  await studio.choose("weight", "semibold");
  const weight = () =>
    studio.node(1).evaluate((node) => getComputedStyle(node).fontWeight);
  await expect.poll(weight).toBe("600");
  expect(studio.read()).toBe(before);
  goOn(true);
  await studio.saved(
    before.replace("<Text>Lin", '<Text weight="semibold">Lin'),
  );
  expect(await weight()).toBe("600");
});

test("the canvas shows a default again before the file has it", async ({
  studio,
  page,
}) => {
  const before = studio.read();
  const goOn = await hold(page);
  await studio.selectLayer(0);
  await page
    .getByRole("radiogroup", { name: "Direction" })
    .locator("[title],label")
    .filter({ has: page.getByRole("radio", { name: "Column" }) })
    .first()
    .click();
  const direction = () =>
    studio.node(0).evaluate((node) => getComputedStyle(node).flexDirection);
  await expect.poll(direction).toBe("column");
  expect(studio.read()).toBe(before);
  goOn(true);
  await studio.saved(before.replace(' direction="row"', ""));
  expect(await direction()).toBe("column");
});

test("a refused choice leaves the canvas", async ({ studio, page }) => {
  const before = studio.read();
  const goOn = await hold(page);
  await studio.selectLayer(1);
  const weight = () =>
    studio.node(1).evaluate((node) => getComputedStyle(node).fontWeight);
  const first = await weight();
  await studio.choose("weight", "semibold");
  await expect.poll(weight).toBe("600");
  goOn(false);
  await expect.poll(weight).toBe(first);
  expect(studio.read()).toBe(before);
});

test("the canvas shows text while it is typed", async ({ studio, page }) => {
  const before = studio.read();
  await studio.selectLayer(2);
  const text = page.getByRole("textbox", { name: "Text", exact: true });
  await text.fill("Follow Lin");
  await expect(studio.node(2)).toHaveText("Follow Lin");
  expect(studio.read()).toBe(before);
  await page.keyboard.press("Escape");
  await expect(studio.node(2)).toHaveText("Follow");
  await text.fill("Following");
  await page.keyboard.press("Enter");
  await studio.saved(before.replace(">Follow<", ">Following<"));
  await expect(studio.node(2)).toHaveText("Following");

  await studio.selectLayer(3);
  const part = page.getByRole("textbox", { name: "Text part 1" });
  await part.fill("Here since");
  await expect(studio.node(3)).toHaveText("Here since May with friends");
  await page.keyboard.press("Enter");
  await expect.poll(studio.read).toContain("Here since <b>May</b>");
});
