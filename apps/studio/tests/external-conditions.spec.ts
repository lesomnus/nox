import { join } from "node:path";
import { check } from "prettier";
import { built, layer, onElementOnly, open, test, type App } from "./external";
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
// Another screen with a style sheet of its own.
const other = `import styles from './other.module.css'

export default function Other() {
	return <main className={styles.other}>Other</main>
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
    files: {
      ...{ [files.css]: css, [files.screen]: screen },
      "src/screens/other.module.css": ".other {\n\tpadding: 9px;\n}\n",
      "src/screens/other.tsx": other,
    },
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
  await onElementOnly(studio);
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

test("a screen that comes back has no conditions from being turned off", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await open(studio, "welcome");
  const notice = studio.screen().getByText("Notice");
  await expect(notice).toHaveCSS("padding-top", /18px|32px/);
  // The style sheet of the screen before stays in the page and is off here, while the rules are
  // read again because of the new one.
  await open(studio, "other");
  await expect(studio.screen().getByText("Other")).toHaveCSS(
    "padding-top",
    "9px",
  );
  await expect
    .poll(() =>
      studio
        .screen()
        .locator('style[data-vite-dev-id$="welcome.module.css"]')
        .getAttribute("media"),
    )
    .toBe("not all");
  await open(studio, "welcome");
  await expect(notice).toBeVisible();
  await layer(studio, "div").click();
  await widen(studio, "320");
  await expect(notes(studio)).toHaveText([
    "Also 32px from 768px up, by .notice",
  ]);
  await onElementOnly(studio);
  await studio.field("padding").fill("12");
  await studio.field("padding").press("Enter");
  await expect(notes(studio).first()).toContainText(
    "Overrides 32px from 768px up, by .notice",
  );
  const tidy = page.getByRole("region", { name: "Tidy" });
  await tidy.getByRole("button", { name: /^Tidy/ }).click();
  await expect(tidy).toContainText(
    "It wins over .notice, which says 32px from 768px up.",
  );
  await expect(tidy).not.toContainText("not all");
  await page
    .getByRole("combobox", { name: "Where the padding counts" })
    .click();
  await expect(page.getByRole("option")).toHaveText([
    "Only below 768pxReplaces 18px",
    "Only from 768px upReplaces 32px",
    "At every width",
  ]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => app.read(files.screen)).toBe(screen);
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
  // The page has the margins of the browser, so the Stack is 16px narrower than the window.
  await expect
    .poll(() => app.read(files.screen))
    .toMatch(/<Stack below=\{\{ width: 684, gap: 8 \}\} className="wide">/);
  await expect(stack).toHaveCSS("row-gap", "40px");
  await widen(studio, "320");
  await expect(stack).toHaveCSS("row-gap", "8px");
  await expectTidy(app);
});
