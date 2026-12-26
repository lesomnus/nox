import { readFileSync } from "node:fs";
import { expect, profile, test } from "./studio";

// A file that cannot be opened is refused.
test.use({ logs: /400 .*__nox\/screens/ });
test("a size hugs, fills, is fixed or returns to its default", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  const width = page.getByRole("radiogroup", { name: "width sizing" });
  const to = (value: string) =>
    profile.replace("<Text>D", `<Text width=${value}>D`);
  await width.getByRole("radio", { name: "Fill" }).check({ force: true });
  await studio.saved(to('"fill"'));
  await width.getByRole("radio", { name: "Hug" }).check({ force: true });
  await studio.saved(to('"hug"'));
  await studio.field("width").fill("180");
  await expect(studio.node(3)).toHaveCSS("width", "180px");
  await studio.field("width").press("Enter");
  await studio.saved(to("{180}"));
  await expect(width.getByRole("radio", { name: "Fixed" })).toBeChecked();
  await studio.field("width").fill("50%");
  await studio.field("width").press("Enter");
  await studio.saved(to('"50%"'));
  // An impossible value is refused before it reaches the file.
  await studio.field("width").fill("wide");
  await expect(studio.field("width")).toHaveAttribute("aria-invalid", "true");
  await studio.field("width").press("Enter");
  await studio.field("width").press("Escape");
  await expect(studio.field("width")).toHaveValue("50%");
  await studio.button("Reset Width").click({ force: true });
  await studio.saved(profile);
});

test("colors take a theme token, a value or nothing", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await studio.button("Choose background").click();
  await studio.button("background raised").click();
  const token = profile.replace('"#232427"', '"raised"');
  await studio.saved(token);
  const input = page.getByRole("textbox", { name: "background" });
  await expect(input).toHaveValue("raised");
  await input.fill("rebeccapurple");
  await expect(studio.node(0)).toHaveCSS(
    "background-color",
    "rgb(102, 51, 153)",
  );
  expect(studio.read()).toBe(token);
  await input.press("Enter");
  await studio.saved(profile.replace('"#232427"', '"rebeccapurple"'));
  await input.fill("");
  await input.press("Enter");
  await studio.saved(profile.replace(' background="#232427"', ""));
});

test("less common properties open on demand and tokens apply", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  await expect(studio.field("grow")).toHaveCount(0);
  await studio.button("More size properties").click();
  await studio.field("grow").fill("1.5");
  await studio.field("grow").press("Enter");
  const grown = profile.replace("<Text>D", "<Text grow={1.5}>D");
  await studio.saved(grown);
  await page.getByRole("combobox", { name: "size unit" }).click();
  await page.getByRole("option", { name: /^xl/ }).click();
  // Prettier puts text on its own line when a tag has several attributes.
  await studio.saved(
    profile.replace(
      "<Text>Designer</Text>",
      '<Text size="xl" grow={1.5}>\n      Designer\n    </Text>',
    ),
  );
  await expect(studio.node(3)).toHaveCSS("font-size", "20px");
});

test.describe("responsive rules", () => {
  test.use({
    source: profile.replace(
      "gap={16}",
      'gap={16} below={{ width: 360, direction: "row", gap: "sm" }}',
    ),
  });
  test("have fields for everything they change", async ({ studio, page }) => {
    await studio.selectLayer(0);
    await expect(studio.field("rule 1 width")).toHaveValue("360");
    await expect(
      page.getByRole("combobox", { name: "rule 1 direction", exact: true }),
    ).toHaveText("row");
    const gap = page.getByRole("combobox", { name: /^rule 1 gap/ });
    await expect(gap).toContainText("sm");
  });
});

test("another screen opens without restarting", async ({ studio, page }) => {
  const fixture = "apps/studio/fixtures/detail.tsx";
  const before = readFileSync(fixture, "utf8");
  await page.getByRole("combobox", { name: "Screen" }).click();
  await page.getByRole("option", { name: /^detail/ }).click();
  // The page loads again with the other screen, which takes long on a busy machine.
  await expect(page.locator(".save-state")).toHaveText("Saved to detail.tsx", {
    timeout: 20_000,
  });
  await expect(page.getByRole("combobox", { name: "Screen" })).toContainText(
    "detail",
  );
  expect(readFileSync(fixture, "utf8")).toBe(before);
  expect(studio.read()).toBe(profile);
  const status = (name: string) =>
    page.evaluate(
      async (path) =>
        (
          await fetch("/__nox/screens", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path }),
          })
        ).status,
      name,
    );
  expect(await status("apps/studio/vite.config.ts")).toBe(400);
  expect(await status("../secret.tsx")).toBe(400);
});
