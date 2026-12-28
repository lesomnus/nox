import {
  chmodSync,
  linkSync,
  mkdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import type { Page } from "@playwright/test";
import { expect, profile, test } from "./studio";

/** How long a page may take to be there on a busy machine. */
const SLOW = { timeout: 40_000 };
const alert = (page: Page) => page.locator(".error-notice");

/** Studio is there with another screen, and its ways to open one work. */
async function expectShell(page: Page, not: string) {
  await expect(page.locator(".save-state")).toContainText("Saved to", SLOW);
  await expect(page.locator(".save-state")).not.toContainText(not);
  await expect(page.locator(".studio-failed")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Screens" })).toBeVisible();
  await expect(page.getByRole("treeitem").first()).toBeVisible();
}

test("a window whose screen was deleted opens another one and says so once", async ({
  studio,
  page,
}) => {
  test.setTimeout(120_000);
  rmSync(studio.file);
  await page.reload();
  await expectShell(page, "profile.tsx");
  await expect(alert(page)).toContainText("profile.tsx is no longer there");
  await expect(alert(page)).not.toContainText("edit server");
  await page.keyboard.press("Control+o");
  await expect(page.getByRole("dialog", { name: "Open file" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.reload();
  await expectShell(page, "profile.tsx");
  await expect(alert(page)).toHaveCount(0);
});

test("a new window opens although the last screen was deleted", async ({
  studio,
  page,
}) => {
  test.setTimeout(120_000);
  rmSync(studio.file);
  const context = await page.context().browser()!.newContext();
  const other = await context.newPage();
  await other.goto(studio.url);
  await expectShell(other, "profile.tsx");
  await expect(alert(other)).toContainText("profile.tsx is no longer there");
  await context.close();
});

test("whatever is wrong with a file, Studio opens and tells what it is", async ({
  studio,
  page,
}) => {
  test.setTimeout(300_000);
  const { file } = studio;
  const path = relative(process.cwd(), file);
  const twin = join(dirname(file), "twin.tsx");
  const clean = () => {
    rmSync(file, { recursive: true, force: true });
    rmSync(twin, { force: true });
  };
  const cases: [string, () => void, string?][] = [
    ["outside the workspace", () => {}, "../elsewhere.tsx"],
    ["Only TSX", () => {}, "package.json"],
    ["not valid UTF-8", () => writeFileSync(file, Buffer.from([0xff, 0, 1]))],
    ["larger than 2 MiB", () => writeFileSync(file, " ".repeat(2 ** 21 + 1))],
    [
      "hard link",
      () => {
        writeFileSync(file, profile);
        linkSync(file, twin);
      },
    ],
    ["Only TSX", () => mkdirSync(file)],
    [
      "no permission to read",
      () => {
        writeFileSync(file, profile);
        chmodSync(file, 0);
      },
    ],
  ];
  for (const [reason, prepare, other] of cases) {
    clean();
    prepare();
    await page.evaluate(
      (path) => sessionStorage.setItem("nox-studio-screen", path),
      other ?? path,
    );
    await page.reload();
    await expectShell(page, "profile.tsx");
    await expect(alert(page)).toContainText("was not opened");
    await expect(alert(page)).toContainText(reason);
  }
  clean();
});

test("the header and undo know that the file was deleted", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await studio.field("gap").fill("20");
  await studio.field("gap").press("Enter");
  await expect.poll(studio.read).toContain("gap={20}");
  await expect(page.locator(".editor-badge")).toHaveText("You can edit");
  rmSync(studio.file);
  await expect(page.locator(".editor-badge")).toHaveText("File deleted", SLOW);
  await page.keyboard.press("Control+z");
  const stuck = page.getByRole("status", { name: "Undo and redo" });
  await expect(stuck).toContainText("profile.tsx was deleted since.");
});

test("a read-only file is replaced only if the person says so", async ({
  studio,
  page,
}) => {
  const mode = () => statSync(studio.file).mode & 0o777;
  const setGap = async (value: string) => {
    await studio.field("gap").fill(value);
    await studio.field("gap").press("Enter");
  };
  chmodSync(studio.file, 0o444);
  await studio.selectLayer(0);
  await setGap("20");
  await expect(alert(page)).toContainText("profile.tsx is read-only.", SLOW);
  expect(studio.read()).toBe(profile);

  await alert(page).getByRole("button", { name: "Save anyway" }).click();
  await expect.poll(studio.read, SLOW).toContain("gap={20}");
  await expect(alert(page)).toHaveCount(0);
  expect(mode()).toBe(0o444);

  // Once is enough for this file, and undo does not ask either.
  await setGap("24");
  await expect.poll(studio.read, SLOW).toContain("gap={24}");
  await studio.button("Undo").click();
  await expect.poll(studio.read, SLOW).toContain("gap={20}");
  await expect(alert(page)).toHaveCount(0);
  expect(mode()).toBe(0o444);
});
