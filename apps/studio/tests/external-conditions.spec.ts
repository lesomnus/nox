import { join } from "node:path";
import { check } from "prettier";
import { built, layer, open, test, type App } from "./external";
import { outsideAgent } from "./pictures";
import { expect, type Studio } from "./studio";

// Rules for some widths in an app without Tailwind: a CSS Module with `@media`, for an element and
// for a Stack.
const css = `.notice {
	padding: 18px;
	gap: 4px;
}
@media (min-width: 768px) {
	.notice {
		padding: 32px;
	}
}
@layer app {
	@media (min-width: 700px) {
		:global(.wide) {
			gap: 40px;
		}
	}
}
`;
const screen = `import { Stack, Text } from '@lesomnus/nox'
import styles from './welcome.module.css'

export default function Welcome() {
	return (
		<main>
			<div className={styles.notice}>Notice</div>
			<Stack className="wide">
				<Text>One</Text>
				<Text>Two</Text>
			</Stack>
		</main>
	)
}
`;
const files = {
  css: "src/screens/welcome.module.css",
  screen: "src/screens/welcome.tsx",
};
test.use({
  example: {
    name: "studio-app",
    screen: "src/screens/account.tsx",
    files: { [files.css]: css, [files.screen]: screen },
  },
});
const widen = ({ page }: Studio, width: string) =>
  page
    .getByRole("radiogroup", { name: "Frame width" })
    .first()
    .getByRole("radio", { name: width, exact: true })
    .click();
const notes = ({ page }: Studio) => page.locator(".field-conditions");
const expectTidy = async (app: App) => {
  const settings = JSON.parse(app.read(".prettierrc.json"));
  for (const [file, parser] of [
    [files.css, "css"],
    [files.screen, "typescript"],
  ])
    expect(await check(app.read(file), { ...settings, parser })).toBe(true);
};

test("the rule of a CSS Module takes a value that is for the rest only", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await open(studio, "welcome");
  const notice = studio.screen().getByText("Notice");
  await widen(studio, "320");
  await expect(notice).toHaveCSS("padding-top", "18px");
  await layer(studio, "div").click();
  await expect(notes(studio).first()).toHaveText(
    "Also 32px from 768px up, by .notice",
  );
  await studio.field("padding").fill("12");
  await studio.field("padding").press("Enter");
  await expect
    .poll(() => app.read(files.screen))
    .toContain("style={{ padding: 12 }}");
  await expect(notes(studio).first()).toContainText(
    "Overrides 32px from 768px up, by .notice",
  );

  // An agent elsewhere hears the same.
  const outside = await outsideAgent(page, {
    command: process.execPath,
    args: [app.cli, "mcp", "--root", app.root],
    env: {
      NOX_STUDIO_STATE_DIR: "",
      NOX_STUDIO_MCP: process.env.NOX_STUDIO_MCP ?? built("nox-studio-mcp"),
    },
  });
  try {
    const layers = async () =>
      JSON.stringify(
        await outside.use("studio_read", {
          path: files.screen,
          include: ["layers"],
        }),
      );
    await expect
      .poll(layers)
      .toContain(
        '"conditional":{"padding":["32px from 768px up, by .notice, which this value overrides"]}',
      );
  } finally {
    await outside.close();
  }

  await page
    .getByRole("combobox", { name: "Where the padding counts" })
    .click();
  await page.getByRole("option", { name: "Only below 768px" }).click();
  await expect
    .poll(() => app.read(files.css))
    .toBe(css.replace("padding: 18px", "padding: 12px"));
  await expect.poll(() => app.read(files.screen)).toBe(screen);
  await expect(notice).toHaveCSS("padding-top", "12px");
  await widen(studio, "960");
  await expect(notice).toHaveCSS("padding-top", "32px");
  await expect(notes(studio).first()).toHaveText(
    "32px only from 768px up, by .notice",
  );
  await expectTidy(app);
});

test("a Stack takes it in a rule for its own width", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await open(studio, "welcome");
  const stack = studio.screen().locator(".wide");
  await widen(studio, "960");
  await expect(stack).toHaveCSS("row-gap", "40px");
  await layer(studio, "Stack").click();
  await expect(notes(studio).first()).toHaveText(
    "40px only from 700px up, by wide",
  );
  await studio.field("gap").fill("8");
  await studio.field("gap").press("Enter");
  await expect(stack).toHaveCSS("row-gap", "8px");
  const where = page.getByRole("combobox", { name: "Where the gap counts" });
  await where.click();
  await page.getByRole("option", { name: "Only below 700px" }).click();
  await expect
    .poll(() => app.read(files.screen))
    .toMatch(/<Stack below=\{\{ width: 700, gap: 8 \}\} className="wide">/);
  await expect(stack).toHaveCSS("row-gap", "40px");
  await widen(studio, "320");
  await expect(stack).toHaveCSS("row-gap", "8px");
  await expectTidy(app);
});
