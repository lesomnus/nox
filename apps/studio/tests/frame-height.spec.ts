import { expect, profile, test } from "./studio";

test("the frame shrinks again after an absurd height", async ({
  studio,
  page,
}) => {
  const art = page.locator(".art");
  const height = async () => Math.round((await art.boundingBox())!.height);
  const before = await height();
  await studio.selectLayer(0);
  await studio.field("gap").fill("100000");
  await studio.field("gap").press("Enter");
  await studio.saved(profile.replace("gap={16}", "gap={100000}"));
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

test.describe("elements that get another ID with an edit", () => {
  // React keeps the elements of a component with a name.
  const page = `export default function Page() {
  return (
    <main>
      <h1>Welcome</h1>
      <p>Everything in the shop.</p>
      <input aria-label="Search" />
      <button type="button">Search</button>
      <a href="#help">Help</a>
    </main>
  );
}
`;
  test.use({ source: page });
  test("keep their size and stay hidden or shown", async ({
    studio,
    page: tab,
  }) => {
    await studio.layers().filter({ hasText: "Everything" }).first().click();
    await tab.keyboard.press("ControlOrMeta+Shift+h");
    await expect(studio.screen().locator("p")).toBeHidden();
    // How they are right after React changed them, also if it is over before the next paint.
    const watched = await studio
      .screen()
      .locator("main")
      .evaluateHandle((main) => {
        const looks = new Set<string>();
        const look = () =>
          looks.add(
            [...main.querySelectorAll("p,input,button,a")]
              .map((e) => `${e.tagName} ${e.getBoundingClientRect().height}`)
              .join(),
          );
        look();
        new MutationObserver(look).observe(main, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
        return looks;
      });
    await studio.layers().filter({ hasText: "Welcome" }).first().click();
    await tab.keyboard.press("Delete");
    await expect(studio.screen().locator("h1")).toHaveCount(0);
    await studio.loaded();
    expect(await watched.evaluate((looks) => [...looks])).toHaveLength(1);
  });
});
