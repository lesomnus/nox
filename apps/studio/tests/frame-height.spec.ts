import { expect, profile, test } from "./studio";

test("the frame shrinks again after an absurd height", async ({
  studio,
  page,
}) => {
  const art = page.locator(".art");
  const height = async () => Math.round((await art.boundingBox())!.height);
  const before = await height();
  await studio.selectLayer(0);
  await studio.field("gap").fill("1000000000");
  await studio.field("gap").press("Enter");
  await studio.saved(profile.replace("gap={16}", "gap={1000000000}"));
  await expect(art).toHaveCSS("height", "20000px");
  await page.keyboard.press("Control+z");
  await studio.saved(profile);
  await expect.poll(height).toBe(before);
});

test.describe("a page with the height of the viewport", () => {
  const page = (rows: number) => `import { Stack, Text } from "@lesomnus/nox";
export default () => <Stack style={{ minHeight: "100vh" }}>
  <div style={{ height: ${rows} }} />
  <Text>End</Text>
</Stack>;
`;
  test.use({ source: page(1500) });
  test("shrinks with its content", async ({ studio, page: tab }) => {
    const height = async () =>
      Math.round((await tab.locator(".art").boundingBox())!.height);
    await tab.keyboard.press("Control+0");
    await expect.poll(height).toBeGreaterThan(1500);
    studio.write(page(1000));
    await expect.poll(height).toBeLessThan(1100);
    expect(await height()).toBeGreaterThan(1000);
    studio.write(page(100));
    await expect.poll(height).toBe(800);
  });
});
