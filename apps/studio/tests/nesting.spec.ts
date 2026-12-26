import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "./studio";

const source = `import { Button, Stack } from "@lesomnus/nox";
import { Line, Panel } from "./line";

export default function Records() {
  return (
    <main>
      <a href="#one">
        <div>
          <span>One</span>
        </div>
      </a>
      <Stack>
        <Button type="button">Go</Button>
      </Stack>
      <table>
        <tbody>
          <Line name="First" />
        </tbody>
      </table>
      <Panel />
    </main>
  );
}
`;
const parts = `export function Line({ name = "New" }: { name?: string }) {
  return (
    <tr>
      <td>{name}</td>
    </tr>
  );
}
export const Panel = () => <section>Panel</section>;
`;
test.use({
  source: source.replace(/import \{ Line.*\n| *<(Line|Panel).*\n/g, ""),
  types: true,
});

const find = async (page: Page, query: string) => {
  await page.keyboard.press("/");
  await page.getByRole("combobox", { name: "Find a component" }).fill(query);
};

test("what HTML does not allow goes to the next place that takes it", async ({
  studio,
  page,
}) => {
  writeFileSync(resolve(dirname(studio.file), "line.tsx"), parts);
  await studio.writeOutside(source);
  await expect(studio.screen().getByText("First")).toBeVisible();
  const layer = (hasText: string | RegExp) =>
    studio.layers().filter({ hasText }).first();
  const dialog = page.getByRole("dialog");
  const option = (name: string) =>
    page.getByRole("option", { name, exact: true });

  // Somewhere inside a link, which is not the direct parent.
  await layer("div").click();
  await find(page, "button");
  await expect(option("Button").first()).toContainText("into main");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // The source of a component tells what it is.
  await layer("tbody").click();
  await find(page, "panel");
  await expect(option("Panel")).toContainText("into main", {
    timeout: 60_000,
  });
  await page.getByRole("combobox", { name: "Find a component" }).fill("line");
  await expect(option("Line")).not.toContainText("into main");
  await option("Line").click();
  const first = '          <Line name="First" />\n';
  await studio.saved(source.replace(first, first + "          <Line />\n"));
  await expect(studio.screen().locator("tbody tr")).toHaveCount(2);
});

test("a container cannot be dragged into a link with a button in it", async ({
  studio,
  page,
}) => {
  const link = () => /<a [^]*<\/a>/.exec(studio.read())![0];
  const before = link();
  const plain = studio.read();
  const row = (hasText: string) => studio.layers().filter({ hasText }).first();
  await row("Stack").dragTo(row("div"));
  // It goes among the siblings of the link instead.
  await expect.poll(studio.read).not.toBe(plain);
  expect(link()).toBe(before);
  await row("Button").click();
  await page.keyboard.press("Delete");
  await expect.poll(studio.read).not.toContain("<Button");
  await row("Stack").dragTo(row("div"));
  await expect.poll(studio.read).not.toMatch(/<\/a>[^]*<Stack/);
  expect(link()).toContain("<Stack");
});
