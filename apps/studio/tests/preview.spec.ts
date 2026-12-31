import { basename, dirname } from "node:path";
import { expect, profile, test } from "./studio";

// React logs what the screen throws.
test.use({ logs: /Error: No name/ });
test("Preview uses the running app and Design protects it", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  const follow = studio
    .screen()
    .getByRole("button", { name: "Follow", includeHidden: true });
  const press = async () => {
    const { x, y } = await studio.center(follow);
    await page.mouse.click(x, y);
  };
  await press();
  await expect(follow).toHaveText("Follow");
  await page.keyboard.press("p");
  await expect(page.getByRole("radio", { name: "Preview" })).toBeChecked();
  await expect(studio.selection()).toHaveCount(0);
  await expect(page.locator(".spacing")).toHaveCount(0);
  await expect(page.locator(".save-state")).toContainText("running app");
  await press();
  await expect(follow).toHaveText("Following");
  // Single-letter shortcuts belong to the app while it has focus.
  await page.keyboard.press("v");
  await expect(page.getByRole("radio", { name: "Preview" })).toBeChecked();
  await page.keyboard.press("Control+e");
  await expect(page.getByRole("radio", { name: "Design" })).toBeChecked();
  // The app keeps its state between modes.
  await expect(follow).toHaveText("Following");
  expect(studio.read()).toBe(profile);
});

test("a screen that throws leaves Studio running", async ({ studio, page }) => {
  studio.write(
    profile.replace('const name="Lin Park";', 'throw new Error("No name");'),
  );
  const notice = page.locator(".problem-notice");
  await expect(notice).toContainText("No name");
  await expect(notice).toContainText("could not render");
  // What worked last stays visible.
  await expect(studio.screen().locator("body")).toContainText("Designer");
  studio.write(profile);
  await expect(notice).toHaveCount(0);
  await expect(
    studio.screen().getByText("Lin Park", { exact: true }),
  ).toBeVisible();
});

test.describe("a flow through several screens", () => {
  test.use({
    source: `export default function Home() {
  return (
    <main>
      <a href="/orders">See orders</a>
      <button type="button">Go</button>
    </main>
  );
}
`,
    files: {
      "orders.tsx": `export default function Orders() {
  return <main>All orders</main>;
}
`,
    },
  });
  // The files of a test are in a hidden folder, where no project has its screens.
  test.beforeEach(({ studio, page }) => {
    const file = `apps/studio/${basename(dirname(studio.file))}/orders.tsx`;
    return page.route(/__nox\/routes/, (route) =>
      route.fulfill({ json: [{ path: "/orders", file }] }),
    );
  });
  test("goes on where the app goes to", async ({ studio, page }) => {
    await page.keyboard.press("p");
    const link = studio.screen().getByRole("link", { name: "See orders" });
    const { x, y } = await studio.center(link);
    await page.mouse.click(x, y);
    const notice = page.locator(".away-notice");
    await expect(notice).toContainText("/orders");
    await notice.getByRole("button", { name: "Open orders" }).click();
    await expect(studio.screen().locator("body")).toContainText("All orders");
    await expect(page.getByRole("radio", { name: "Preview" })).toBeChecked();
    await expect(notice).toHaveCount(0);
  });
  test("starts with a click that somebody picks a screen for", async ({
    studio,
    page,
  }) => {
    await studio.layers().filter({ hasText: "Go" }).click();
    await page.getByRole("combobox", { name: "On click" }).click();
    await page.getByRole("option", { name: "Go to a page…" }).click();
    await page.getByRole("combobox", { name: "Screen to go to" }).click();
    await page.getByRole("option", { name: /^orders/ }).click();
    const address = page.getByRole("textbox", { name: "Address" });
    await expect(address).toHaveValue("/orders");
    await address.press("Enter");
    await page
      .getByRole("group", { name: "Code to add" })
      .getByRole("button", { name: "Apply" })
      .click();
    await expect
      .poll(studio.read)
      .toContain('onClick={() => window.location.assign("/orders")}');
  });
});

const strict = (
  level: number,
) => `function Strict({ level }: { level: number }) {
  if (level > 5) throw new Error("boom");
  return <p>Level {level}</p>;
}
export default function Page() {
  return (
    <main>
      <Strict level={${level}} />
    </main>
  );
}
`;
test.describe("a change that makes the screen throw", () => {
  test.use({ source: strict(1), logs: /boom/ });
  test("can be undone where Studio says so", async ({ studio, page }) => {
    await studio.layers().filter({ hasText: "Strict" }).first().click();
    const level = page.getByRole("spinbutton", { name: "Level", exact: true });
    await level.fill("6");
    await level.press("Enter");
    const notice = page.locator(".problem-notice");
    await expect(notice).toContainText("boom");
    await expect(notice).toContainText("shows the last version that worked");
    await notice.getByRole("button", { name: "Undo" }).click();
    await studio.saved(strict(1));
    await expect(notice).toHaveCount(0);
    await expect(studio.screen().getByText("Level 1")).toBeVisible();
  });
});
test.describe("a screen that never rendered", () => {
  test.use({ logs: /boom/ });
  test("says that the canvas shows nothing", async ({ studio, page }) => {
    studio.write(
      `export default function Never() {\n  throw new Error("boom");\n}\n`,
    );
    const notice = page.locator(".problem-notice");
    await expect(notice).toContainText("boom");
    await expect(notice).toContainText("shows the last version that worked");
    await page.reload();
    await expect(notice).toContainText("boom", { timeout: 20_000 });
    await expect(notice).toContainText(
      "The canvas is empty until this is fixed",
    );
    await expect(notice.getByRole("button", { name: "Undo" })).toHaveCount(0);
  });
});

test("the shortcuts of Design work after the app had the focus in a dialog", async ({
  studio,
  page,
}) => {
  test.setTimeout(90_000);
  const files = [studio.read()];
  const changed = async () => {
    await expect.poll(studio.read).not.toBe(files.at(-1));
    const now = studio.read();
    await studio.saved(now);
    files.push(now);
  };
  for (const name of ["dialog", "button"]) {
    await studio.selectLayer(0);
    await page.keyboard.press("/");
    await page.keyboard.type(name);
    await page.keyboard.press("Enter");
    await changed();
  }
  await page.getByRole("combobox", { name: /On click/ }).click();
  await page
    .getByRole("option", { name: /dialog/i })
    .first()
    .click();
  await page.getByRole("button", { name: "Apply" }).click();
  await changed();
  await page.keyboard.press("Escape");
  await page.keyboard.press("p");
  const screen = studio.screen();
  await expect(async () => {
    await studio.click(screen.getByRole("button", { name: "Button" }).last());
    await expect(screen.getByRole("dialog")).toBeVisible({ timeout: 2000 });
  }).toPass();
  await page.keyboard.press("Control+e");
  await expect(page.locator(".viewport")).toHaveAttribute(
    "data-mode",
    "design",
  );
  for (const before of files.slice(0, -1).reverse()) {
    await page.keyboard.press("Control+z");
    await studio.saved(before);
  }
  await page.keyboard.press("Control+Shift+z");
  await studio.saved(files[1]);
  await expect(page.locator(".viewport")).toBeFocused();
});

test("a dialog that goes off the canvas never has the keyboard", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await page.keyboard.press("/");
  await page.keyboard.type("dialog");
  await page.keyboard.press("Enter");
  // It is on the canvas while something of it is selected.
  const dialog = studio.screen().getByRole("dialog", { includeHidden: true });
  await expect(dialog).toHaveCount(1);
  // Studio takes the keyboard back at once, but not the keys that came before.
  await page.evaluate(() => {
    const seen = window as unknown as { lost: number };
    seen.lost = 0;
    addEventListener("blur", () => seen.lost++);
  });
  await studio.selectLayer(0);
  await expect(dialog).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as unknown as { lost: number }).lost),
  ).toBe(0);
});
