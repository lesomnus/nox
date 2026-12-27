import { resolve } from "node:path";
import { outsideAgent, type OutsideAgent } from "./pictures";
import { expect, test as base } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";

export default function Screen() {
  return (
    <Stack gap={8}>
      <Text>One</Text>
    </Stack>
  );
}
`;
const test = base.extend<{ outside: OutsideAgent }>({
  outside: async ({ studio, page }, use) => {
    const agent = await outsideAgent(page, {
      command: process.execPath,
      args: [resolve("apps/studio/agent/mcp.mjs")],
      env: { NOX_STUDIO_STATE_DIR: resolve(studio.file, "../state") },
    });
    await use(agent);
    await agent.close();
  },
});
// The screen does break, which is what the errors are about.
test.use({ source, types: true, logs: /total is not defined/ });

test("a draft with errors says so, and is not saved by one click", async ({
  studio,
  page,
  outside,
}) => {
  const path = await outside.ask("Show the total");
  await outside.edit(path, (id) => [
    { type: "insert_jsx", id: id("Stack"), code: "<Text>{total}</Text>" },
  ]);
  // The agent is told, and hands it over all the same.
  await outside.edit(path, (id) => [
    { type: "set", id: id("Stack"), name: "gap", value: 12 },
  ]);
  while (true) {
    const done = await outside
      .use("studio_commit", { note: "Done" })
      .catch(() => undefined);
    if (done) break;
  }

  const review = page.getByRole("region", { name: "Ready for you to review" });
  const errors = review.getByRole("group", { name: "Errors in this draft" });
  await expect(errors).toContainText("1 error in this draft");
  await expect(errors).toContainText("Cannot find name 'total'.");
  await expect(errors).toContainText(/line 7/);
  // A reload knows it too.
  await page.reload();
  await expect(errors).toContainText("Cannot find name 'total'.");
  await expect(
    review.getByRole("button", { name: "Save", exact: true }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Run code" }).click();
  await errors.getByRole("button").first().click();
  await expect(
    page
      .getByRole("region", { name: "Source code" })
      .locator('[data-line="7"]'),
  ).toBeInViewport();
  await expect(
    page
      .getByRole("region", { name: "Source code" })
      .locator("[data-selected=true]"),
  ).toContainText("total");

  const save = review.getByRole("button", { name: "Save with 1 error" });
  await save.click();
  await expect(review.getByRole("alert")).toContainText("may not work");
  expect(studio.read()).toBe(source);
  await review.getByRole("button", { name: "Not yet" }).click();

  // Without the element there is no error either.
  await page.getByRole("treeitem", { name: /total/ }).click();
  await page.keyboard.press("Delete");
  await expect(errors).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(errors).toHaveCount(1);
  await save.click();
  await review.getByRole("button", { name: "Save anyway" }).click();
  await expect.poll(() => studio.read()).toContain("{total}");
});
