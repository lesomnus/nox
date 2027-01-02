import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { built, test as base, type App } from "./external";
import { expect } from "./studio";

const main = `import { createRoot } from "react-dom/client";

createRoot(document.getElementById("root")!).render(<p>Hello</p>);
`;
const orders = `export default function Orders() {
  return <h1>Orders</h1>;
}
`;

/** The app as a new project of Vite, without a word about Studio. */
const test = base.extend<{ scratch: App }>({
  scratch: async ({ app }, use) => {
    app.git("rm", "-r", "--quiet", "--ignore-unmatch", "src", "studio");
    for (const name of ["nox-studio.config.ts", "vite.config.ts"])
      rmSync(join(app.root, name), { force: true });
    mkdirSync(join(app.root, "src"), { recursive: true });
    writeFileSync(join(app.root, "src/main.tsx"), main);
    await use(app);
    app.git("reset", "--quiet", "--hard");
    app.git("clean", "-fdq");
  },
});
const start = (app: App) =>
  app.start(process.env.NOX_STUDIO_SERVER ?? built("nox-studio-server"));

test("without a component there is a page to start from", async ({
  scratch,
  page,
}) => {
  test.setTimeout(180_000);
  const { url, stop } = await start(scratch);
  try {
    await page.goto(url);
    await expect(
      page.getByRole("heading", { name: "There is no screen yet" }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator("main")).toContainText("A screen is a TSX file");
    const file = page.getByRole("button", { name: /^main\.tsx/ });
    await expect(file).toBeDisabled();
    await expect(file).toContainText("It exports no component.");

    await page.keyboard.press("Control+o");
    const find = page.getByRole("dialog", { name: "Open file" });
    await expect(find).toContainText("main.tsx");
    await page.keyboard.press("Escape");
    await expect(find).toHaveCount(0);

    // A file that comes from somewhere else is there by itself.
    writeFileSync(join(scratch.root, "src/orders.tsx"), orders);
    await expect(
      page.getByRole("button", { name: /^orders\.tsx/ }),
    ).toBeEnabled({ timeout: 15_000 });

    await page.getByRole("button", { name: "New screen", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New screen" });
    await expect(dialog.getByLabel("Folder")).toHaveValue("src");
    await dialog.getByRole("textbox", { name: "Name" }).fill("home");
    await dialog.getByRole("button", { name: "Create screen" }).click();
    await expect(page.locator(".save-state")).toHaveText("Saved to home.tsx", {
      timeout: 60_000,
    });
    await expect(page.getByRole("treeitem").first()).toBeVisible();
    expect(scratch.read("src/home.tsx")).toContain("export default");
  } finally {
    await stop();
  }
});

test("the first file with a component is the first screen", async ({
  scratch,
  page,
}) => {
  test.setTimeout(180_000);
  writeFileSync(join(scratch.root, "src/orders.tsx"), orders);
  const { url, stop } = await start(scratch);
  try {
    await page.goto(url);
    await expect(page.locator(".save-state")).toHaveText(
      "Saved to orders.tsx",
      { timeout: 60_000 },
    );
    await expect(page.locator(".error-notice")).toHaveCount(0);
  } finally {
    await stop();
  }
});

test("a setup file that is missing keeps nobody from starting", async ({
  scratch,
  page,
}) => {
  test.setTimeout(180_000);
  writeFileSync(join(scratch.root, "src/orders.tsx"), orders);
  writeFileSync(
    join(scratch.root, "nox-studio.config.ts"),
    `export default {\n  screen: "src/orders.tsx",\n  setup: "studio/gone.tsx",\n};\n`,
  );
  const { url, stop } = await start(scratch);
  try {
    await page.goto(url);
    await expect(page.locator(".save-state")).toHaveText(
      "Saved to orders.tsx",
      { timeout: 60_000 },
    );
    const what =
      "nox-studio.config.ts, line 3: The setup file studio/gone.tsx does not exist.";
    const bar = page.getByRole("region", { name: "Notices" });
    await bar.getByRole("button", { name: /Show$/ }).click();
    await expect(bar).toContainText(what);
    await page.getByRole("button", { name: /Issues?$/ }).click();
    await expect(page.locator(".issues")).toContainText(what);
    mkdirSync(join(scratch.root, "studio"), { recursive: true });
    writeFileSync(
      join(scratch.root, "studio/gone.tsx"),
      "export default {};\n",
    );
    await expect(page.getByText(what)).toHaveCount(0, { timeout: 20_000 });
  } finally {
    await stop();
  }
});

test("a Nox of another release is told, and both versions", async ({
  scratch,
  page,
}) => {
  test.setTimeout(180_000);
  writeFileSync(join(scratch.root, "src/orders.tsx"), orders);
  const file = "node_modules/@lesomnus/nox/package.json";
  const before = scratch.read(file);
  const nox = { ...JSON.parse(before), version: "0.0.9" };
  const own = "node_modules/@lesomnus/nox-studio/package.json";
  const { version } = JSON.parse(scratch.read(own));
  const what = `Studio ${version} with @lesomnus/nox 0.0.9. Take both archives from the same release.`;
  try {
    const same = await start(scratch);
    await same.stop();
    // `--port 0` is a free port, and not the one that Vite gives to the app.
    expect(new URL(same.url).port).not.toMatch(/^(5173|6010)$/);
    expect(same.log().join("\n")).not.toContain("the same release");

    writeFileSync(join(scratch.root, file), JSON.stringify(nox));
    expect(scratch.run("node", scratch.cli, "--version")).toBe(
      `nox-studio ${version}\n@lesomnus/nox 0.0.9\n`,
    );
    const { url, stop, log } = await start(scratch);
    try {
      expect(log().join("\n")).toContain(what);
      await page.goto(url);
      await expect(page.locator(".save-state")).toHaveText(
        "Saved to orders.tsx",
        { timeout: 60_000 },
      );
      await page.getByRole("button", { name: /Issues?$/ }).click();
      await expect(page.locator(".issues")).toContainText(what);
    } finally {
      await stop();
    }
  } finally {
    writeFileSync(join(scratch.root, file), before);
  }
});
