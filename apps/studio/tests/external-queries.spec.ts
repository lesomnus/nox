import { check } from "prettier";
import { layer, open, test, type App } from "./external";
import { expect, type Studio } from "./studio";

// The rules of a class for some widths, in a CSS Module and in plain CSS.
const css = `.notice {
	padding: 18px;
}

@media (max-width: 640px) {
	.notice {
		padding: 6px;
	}
}

@media (min-width: 768px) {
	.notice {
		padding: 32px; /* more room */
		color: #333333;
	}

	.notice:hover {
		color: red;
	}
}

@container (min-width: 300px) {
	.notice {
		gap: 3px;
	}
}
`;
const plain = `.pair {
	padding: 1px;
}

@media (min-width: 768px) {
	.pair {
		padding: 2px;
	}
}
`;
const screen = `import './welcome.css'
import styles from './welcome.module.css'

export default function Welcome() {
	return (
		<main>
			<div className={styles.notice}>Notice</div>
			<p className="pair">One</p>
			<p className="pair">Two</p>
		</main>
	)
}
`;
const files = {
  css: "src/screens/welcome.module.css",
  plain: "src/screens/welcome.css",
  screen: "src/screens/welcome.tsx",
};
test.use({
  example: {
    name: "studio-app",
    screen: "src/screens/account.tsx",
    files: {
      [files.css]: css,
      [files.plain]: plain,
      [files.screen]: screen,
    },
  },
});
const widen = ({ page }: Studio, width: string) =>
  page
    .getByRole("radiogroup", { name: "Frame width" })
    .first()
    .getByRole("radio", { name: width, exact: true })
    .click();
const sheet = ({ page }: Studio) =>
  page.getByRole("region", { name: "Style sheet" });
const field = (studio: Studio, name: string) =>
  sheet(studio).getByRole("textbox", { name, exact: true });
const frameWidth = ({ page }: Studio) =>
  page.getByLabel("Custom frame width").first();
const expectTidy = async (app: App, file: string) => {
  const settings = JSON.parse(app.read(".prettierrc.json"));
  expect(await check(app.read(file), { ...settings, parser: "css" })).toBe(
    true,
  );
};

test("a value in a media query of a CSS Module changes in place", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await open(studio, "welcome");
  await widen(studio, "320");
  const notice = studio.screen().getByText("Notice");
  await expect(notice).toHaveCSS("padding-top", "6px");
  await layer(studio, "div").click();
  await expect(sheet(studio).getByRole("heading", { level: 4 })).toHaveText([
    "Up to 640px",
    "From 768px up",
  ]);
  // What counts only sometimes for another reason stays closed.
  await expect(
    sheet(studio).getByRole("group", { name: ".notice:hover from 768px up" }),
  ).toContainText("Not a single class");
  await expect(sheet(studio)).toContainText(
    "Inside @container (min-width: 300px)",
  );

  // The rule that the frame shows.
  const narrow = field(studio, "padding of .notice up to 640px");
  await narrow.fill("7");
  await expect(notice).toHaveCSS("padding-top", "7px");
  await narrow.press("Enter");
  const first = css.replace("padding: 6px", "padding: 7px");
  await expect.poll(() => app.read(files.css)).toBe(first);
  await expect(notice).toHaveCSS("padding-top", "7px");

  // The line at the field leads to the other one.
  await page
    .getByRole("button", { name: "Also 32px from 768px up, by .notice" })
    .click();
  const wide = field(studio, "padding of .notice from 768px up");
  await expect(wide).toBeFocused();
  const rule = sheet(studio).getByRole("group", {
    name: ".notice from 768px up",
    exact: true,
  });
  await expect(rule).toContainText("Does not apply at this width");
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/queries.png` });
  await wide.fill("40");
  // Here it would never look like that.
  await expect(notice).toHaveCSS("padding-top", "7px");
  await wide.press("Enter");
  const second = first.replace("padding: 32px", "padding: 40px");
  await expect.poll(() => app.read(files.css)).toBe(second);
  await expect(notice).toHaveCSS("padding-top", "7px");

  const show = rule.getByRole("button", { name: "Show at 800px" }).first();
  await show.click();
  await expect(frameWidth(studio)).toHaveValue("800");
  await expect(notice).toHaveCSS("padding-top", "40px");
  await expect(rule).not.toContainText("Does not apply");
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/queries-shown.png` });
  await rule.getByRole("button", { name: "Back to 320px" }).first().click();
  await expect(frameWidth(studio)).toHaveValue("320");
  await expect(notice).toHaveCSS("padding-top", "7px");
  await expect(rule).toContainText("Does not apply at this width");

  await widen(studio, "960");
  await expect(notice).toHaveCSS("padding-top", "40px");
  // One more, and one less.
  await sheet(studio)
    .getByRole("button", { name: "Add gap to .notice from 768px up" })
    .click();
  await field(studio, "gap of .notice from 768px up").fill("12");
  await field(studio, "gap of .notice from 768px up").press("Enter");
  const third = second.replace("#333333;\n", "#333333;\n\t\tgap: 12px;\n");
  await expect.poll(() => app.read(files.css)).toBe(third);
  await rule.getByRole("button", { name: "Reset color" }).click();
  const fourth = third.replace("\t\tcolor: #333333;\n", "");
  await expect.poll(() => app.read(files.css)).toBe(fourth);
  await expectTidy(app, files.css);

  for (const before of [third, second, first, css]) {
    await studio.button("Undo").click();
    await expect.poll(() => app.read(files.css)).toBe(before);
  }
  for (const after of [first, second, third, fourth]) {
    await studio.button("Redo").click();
    await expect.poll(() => app.read(files.css)).toBe(after);
  }
  expect(app.read(files.screen)).toBe(screen);
});

test("a value goes to one side of a width, into the rule that is there", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await open(studio, "welcome");
  await widen(studio, "320");
  await layer(studio, "div").click();
  await studio.field("padding").fill("9");
  await studio.field("padding").press("Enter");
  await expect
    .poll(() => app.read(files.screen))
    .toContain("style={{ padding: 9 }}");
  const notice = studio.screen().getByText("Notice");
  await expect(notice).toHaveCSS("padding-top", "9px");
  await page
    .getByRole("combobox", { name: "Where the padding counts" })
    .click();
  await page.getByRole("option", { name: "Only up to 640px" }).click();
  await expect
    .poll(() => app.read(files.css))
    .toBe(css.replace("padding: 6px", "padding: 9px"));
  await expect.poll(() => app.read(files.screen)).toBe(screen);
  await expect(notice).toHaveCSS("padding-top", "9px");
  await widen(studio, "960");
  await expect(notice).toHaveCSS("padding-top", "32px");
  await expectTidy(app, files.css);
});

test("a rule of plain CSS for some widths changes, and the one for all stays", async ({
  app,
  studio,
}) => {
  await open(studio, "welcome");
  await widen(studio, "960");
  const one = studio.screen().getByText("One");
  await expect(one).toHaveCSS("padding-top", "2px");
  await layer(studio, "p").first().click();
  await expect(sheet(studio).getByRole("note")).toContainText(
    "used by 2 elements",
  );
  const wide = field(studio, "padding of .pair from 768px up");
  await wide.fill("20");
  await wide.press("Enter");
  const first = plain.replace("padding: 2px", "padding: 20px");
  await expect.poll(() => app.read(files.plain)).toBe(first);
  await expect(studio.screen().getByText("Two")).toHaveCSS(
    "padding-top",
    "20px",
  );
  await field(studio, "padding of .pair").fill("3");
  await field(studio, "padding of .pair").press("Enter");
  const second = first.replace("padding: 1px", "padding: 3px");
  await expect.poll(() => app.read(files.plain)).toBe(second);
  await expect(one).toHaveCSS("padding-top", "20px");
  await widen(studio, "320");
  await expect(one).toHaveCSS("padding-top", "3px");
  await expectTidy(app, files.plain);
  await studio.button("Undo").click();
  await expect.poll(() => app.read(files.plain)).toBe(first);
  await studio.button("Undo").click();
  await expect.poll(() => app.read(files.plain)).toBe(plain);
});
