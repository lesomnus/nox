import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Page } from "@playwright/test";
import { format } from "prettier";
import { expect, test, type Studio } from "./studio";

const screen = `import { Button, Dialog, FormField, Stack, Switch, Text } from "@lesomnus/nox";

export default function Settings() {
  return (
    <Stack gap="md" padding="lg">
      <Switch label="Weekly digest" checked={false} onChange={() => {}} />
      <Button type="button">Details</Button>
      <Dialog open={false} onClose={() => {}}>
        <Text>All about it</Text>
      </Dialog>
    </Stack>
  );
}
`;
/** Whether the formatter of the app would leave the file alone. */
const formatted = async (studio: Studio) => {
  const source = studio.read();
  expect(await format(source, { parser: "typescript" })).toBe(source);
};
const layer = (studio: Studio, name: string) =>
  studio.layers().filter({ hasText: name }).first();
const section = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });
const review = (page: Page) => page.getByRole("group", { name: "Code to add" });
const apply = (page: Page) =>
  review(page).getByRole("button", { name: "Apply" }).click();
const pick = async (page: Page, option: string | RegExp) => {
  await page.getByRole("combobox", { name: "On click" }).click();
  await page.getByRole("option", { name: option }).click();
};

test.describe("controls without a state", () => {
  test.use({ source: screen.replace("Dialog, FormField,", "Dialog,") });

  test("get one after a look at the code, and work in Preview", async ({
    studio,
    page,
  }) => {
    const before = studio.read();
    await layer(studio, "Switch").click();
    await section(page, "State").getByRole("button").click();
    await expect(review(page)).toContainText(
      "const [weeklyDigest, setWeeklyDigest] = useState(false);",
    );
    expect(studio.read()).toBe(before);
    await apply(page);
    // Too long for one line, so it is what Prettier makes of it.
    const joined = before
      .replace(/^/, 'import { useState } from "react";\n')
      .replace(
        "Settings() {\n",
        "Settings() {\n  const [weeklyDigest, setWeeklyDigest] = useState(false);\n",
      )
      .replace(
        "checked={false} onChange={() => {}}",
        "checked={weeklyDigest} onChange={setWeeklyDigest}",
      );
    const saved = await format(joined, { parser: "typescript" });
    expect(saved).not.toBe(joined);
    await studio.saved(saved);
    await expect(
      section(page, "State").getByRole("combobox", { name: "State" }),
    ).toContainText("weeklyDigest");
    await page.keyboard.press("Control+z");
    await studio.saved(before);
    await page.keyboard.press("Control+Shift+z");
    await studio.saved(saved);

    await page.keyboard.press("p");
    const control = studio.screen().getByRole("switch");
    await expect(control).not.toBeChecked();
    await control.click();
    await expect(control).toBeChecked();
  });

  test("a button opens a dialog, and that is one step", async ({
    studio,
    page,
  }) => {
    const before = studio.read();
    await layer(studio, "Details").click();
    await pick(page, /^Open Dialog/);
    await expect(review(page)).toContainText("setDialogOpen(true)");
    await apply(page);
    await expect
      .poll(studio.read)
      .toContain("onClick={() => setDialogOpen(true)}");
    expect(studio.read()).toContain(
      "<Dialog open={dialogOpen} onClose={() => setDialogOpen(false)}>",
    );
    await expect(
      page.getByRole("combobox", { name: "On click" }),
    ).toContainText("Open Dialog");
    await formatted(studio);
    const after = studio.read();
    await page.getByRole("button", { name: "Undo" }).click();
    await studio.saved(before);
    await page.getByRole("button", { name: "Redo" }).click();
    await studio.saved(after);
    await page.keyboard.press("p");
    await studio.screen().getByRole("button", { name: "Details" }).click();
    await expect(studio.screen().getByRole("dialog")).toContainText(
      "All about it",
    );
  });

  test("a button toggles a control, goes to a page and stops again", async ({
    studio,
    page,
  }) => {
    await layer(studio, "Details").click();
    await pick(page, /^Toggle Switch/);
    await apply(page);
    await expect
      .poll(studio.read)
      .toContain("onClick={() => setWeeklyDigest((value) => !value)}");

    await pick(page, "Go to a page…");
    const address = page.getByRole("textbox", { name: "Address" });
    await address.fill("javascript:alert(1)");
    await address.press("Enter");
    await expect(section(page, "Interaction").getByRole("alert")).toBeVisible();
    await address.fill("/orders");
    await address.press("Enter");
    await apply(page);
    await expect
      .poll(studio.read)
      .toContain('onClick={() => window.location.assign("/orders")}');
    await formatted(studio);

    // One that has to be broken is still known as what it is.
    const long = "/orders/of/this/month/and/of/the/one/before/with/all/details";
    await address.fill(long);
    await address.press("Enter");
    await apply(page);
    await expect.poll(studio.read).toContain(`assign(\n            "${long}",`);
    await formatted(studio);
    await expect(
      page.getByRole("combobox", { name: "On click" }),
    ).toContainText("Go to a page");
    await expect(address).toHaveValue(long);

    await pick(page, "Nothing");
    await apply(page);
    await expect.poll(studio.read).not.toContain("onClick");
    await expect.poll(studio.read).toContain('<Button type="button">');
  });

  test("an address that is typed stays while another window has the file", async ({
    studio,
    page,
  }) => {
    test.setTimeout(180_000);
    const other = await studio.another();
    await layer(studio, "Details").click();
    await pick(page, "Go to a page…");
    const address = page.getByRole("textbox", { name: "Address" });
    await address.click();
    await page.keyboard.type("/ord");
    // The switch above goes away afterwards, and the button has another ID.
    await other.selectLayer(0);
    await other.dragBy(other.button("Resize right"), 30, 0);
    await expect(page.locator(".save-state")).toContainText("Window 2 is");
    await expect(address).toBeFocused();
    await page.keyboard.type("ers");
    await page.keyboard.press("Enter");
    await other.page.keyboard.press("Escape");
    await other.page.mouse.up();
    await expect(review(page)).toBeVisible();
    await layer(other, "Switch").click();
    await other.page.keyboard.press("Delete");
    await expect.poll(studio.read).not.toContain("<Switch");
    await expect(studio.layers()).toHaveCount(4);
    // The canvas can show that before the edit server tells this window.
    await studio.saved(studio.read());
    await apply(page);
    await expect
      .poll(studio.read)
      .toMatch(/<Button[^]*window\.location\.assign\("\/orders"\)[^]*Details/);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await other.page.context().close();
  });

  test("Issues lists them with a fix", async ({ studio, page }) => {
    await page.getByRole("button", { name: "2 Issues" }).click();
    const fixes = page.getByRole("button", { name: /^Add state: / });
    await expect(fixes).toHaveCount(2);
    await fixes.first().click();
    await apply(page);
    await expect.poll(studio.read).toContain("checked={weeklyDigest}");
    await expect(fixes).toHaveCount(1);
  });
});

test.describe("other elements with a click", () => {
  const plain = `import { Stack, Text } from "@lesomnus/nox";
import { useState } from "react";

export default function Page() {
  const [open, setOpen] = useState(false);
  return (
    <Stack>
      <button type="button">Details</button>
      <a href="#more">More</a>
      {open && <Text>All about it</Text>}
    </Stack>
  );
}
`;
  const withCard = plain
    .replace('"react";\n', '"react";\nimport { Card } from "./card";\n')
    .replace("      {open", "      <Card />\n      {open");
  test.use({ source: plain, types: true });

  test("are a button and a link of HTML, and a component of the app", async ({
    studio,
    page,
  }) => {
    await layer(studio, "Details").click();
    await pick(page, "Toggle open");
    await expect(review(page)).toContainText("<button onClick=");
    await apply(page);
    await expect
      .poll(studio.read)
      .toContain(
        '<button type="button" onClick={() => setOpen((value) => !value)}>',
      );
    await formatted(studio);

    // The address of a link is a property of its own.
    await layer(studio, "More").click();
    await page.getByRole("combobox", { name: "On click" }).click();
    await expect(page.getByRole("option")).toHaveText([
      "Nothing",
      "Toggle open",
    ]);
    await page.keyboard.press("Escape");
    await expect(section(page, "Interaction")).toContainText(
      "goes to the address in href",
    );

    writeFileSync(
      resolve(dirname(studio.file), "card.tsx"),
      `export function Card({ onRetryPress, onLoad, onAskClick }: {
  onRetryPress?: () => void;
  onLoad?: () => void;
  onAskClick?: () => boolean;
}) {
  onLoad?.();
  void onAskClick;
  return <button type="button" onClick={onRetryPress}>Retry</button>;
}
`,
    );
    await studio.writeOutside(withCard);
    await expect(
      studio.screen().getByRole("button", { name: "Retry" }),
    ).toBeVisible();
    await layer(studio, "Card").click();
    const event = page.getByRole("combobox", { name: "On retry press" });
    await expect(event).toBeVisible({ timeout: 60_000 });
    await expect(
      section(page, "Interaction").getByRole("combobox"),
    ).toHaveCount(1);
    await event.click();
    await page.getByRole("option", { name: "Toggle open" }).click();
    await apply(page);
    await expect
      .poll(studio.read)
      .toContain("<Card onRetryPress={() => setOpen((value) => !value)} />");
    // Its place is under Interaction, and not a second time among the other properties.
    await expect(event).toHaveText("Toggle open");
    await expect(section(page, "Behavior")).toContainText("On load");
    await expect(section(page, "Behavior")).not.toContainText("On retry press");
    await page.keyboard.press("p");
    await studio.screen().getByRole("button", { name: "Retry" }).click();
    await expect(studio.screen().getByText("All about it")).toBeVisible();
  });
});

test.describe("controls in a list", () => {
  test.use({
    source: `import { Stack, Switch } from "@lesomnus/nox";

export default function List() {
  return (
    <Stack>
      {["a", "b"].map((name) => (
        <Switch key={name} label={name} checked={false} onChange={() => {}} />
      ))}
    </Stack>
  );
}
`,
  });
  test("say why one state would not do", async ({ studio, page }) => {
    const before = studio.read();
    await layer(studio, "Switch").click();
    await section(page, "State").getByRole("button").click();
    await apply(page);
    await expect(page.getByText(/This is repeated/).first()).toBeVisible();
    expect(studio.read()).toBe(before);
  });
});

test.describe("other issues", () => {
  test.use({
    source: `import { Box, FormField, Stack, Text } from "@lesomnus/nox";

export default function Page() {
  return (
    <Stack>
      <Text variant="title">Orders</Text>
      <FormField label="Email">
        <input aria-label="Label" />
      </FormField>
    </Stack>
  );
}
`,
  });
  test("are fixed with one click each", async ({ studio, page }) => {
    await expect(studio.screen().getByLabel("Email")).toHaveCount(0);
    await page.getByRole("button", { name: "3 Issues" }).click();
    await page.getByRole("button", { name: /^Use the label/ }).click();
    await expect.poll(studio.read).toContain("<input />");
    await expect(studio.screen().getByLabel("Email")).toBeVisible();
    await page.getByRole("button", { name: /^Make it the h1/ }).click();
    await expect.poll(studio.read).toContain('variant="title" as="h1"');
    await page.getByRole("button", { name: /^Remove unused import/ }).click();
    await expect
      .poll(studio.read)
      .toContain('import { FormField, Stack, Text } from "@lesomnus/nox";');
    await expect(page.getByText("No issues.")).toBeVisible();
  });
  test("never go to the next issue if one goes away under the pointer", async ({
    studio,
    page,
  }) => {
    await page.getByRole("button", { name: "3 Issues" }).click();
    const fixes = page.locator(".issue-fix");
    await expect(fixes).toHaveText([/^Use the label/, /^Make it/, /^Remove/]);
    await fixes.first().hover();
    await page.mouse.down();
    // Somebody else solves it before the button is let go.
    const solved = studio.read().replace(' aria-label="Label"', "");
    await studio.writeOutside(solved);
    await expect(fixes).toHaveText([/^Make it/, /^Remove/]);
    await page.mouse.up();
    // An edit from the release would be saved before this one.
    await fixes.last().click();
    await expect.poll(studio.read).not.toContain("Box");
    expect(studio.read()).toBe(solved.replace("Box, ", ""));
  });
});

test.describe("fields side by side", () => {
  test.use({
    source: `import { Stack } from "@lesomnus/nox";

export default function Page() {
  return <Stack direction="row" gap="sm" width={400}></Stack>;
}
`,
  });
  test("have a label of their own and can share the space", async ({
    studio,
    page,
  }) => {
    for (const name of ["Text field", "Text area"]) {
      await studio.selectLayer(0);
      await page.keyboard.press("/");
      const find = page.getByRole("combobox", { name: "Find a component" });
      await find.fill(name === "Text area" ? "textarea" : name);
      await expect(page.getByRole("option").first()).toHaveAccessibleName(name);
      await find.press("Enter");
      await expect
        .poll(studio.read)
        .toContain(
          name === "Text area" ? "<textarea rows={3} />" : "<input />",
        );
      // The file has it before the inspector shows it instead of the Stack.
      await expect(
        studio.layers().filter({ hasText: "FormField" }).last(),
      ).toHaveAttribute("aria-selected", "true");
      await page
        .getByRole("radiogroup", { name: "width sizing" })
        .getByRole("radio", { name: "Fill" })
        .check({ force: true });
      await expect
        .poll(() => studio.read().match(/width="fill"/g)?.length)
        .toBe(name === "Text area" ? 2 : 1);
    }
    expect(studio.read()).not.toContain("aria-label");
    const fields = studio.screen().getByLabel("Label");
    await expect(fields).toHaveCount(2);
    const [one, two] = [
      (await fields.first().boundingBox())!,
      (await fields.last().boundingBox())!,
    ];
    expect(one.y).toBeCloseTo(two.y, 0);
    expect(one.width).toBeCloseTo(two.width, 0);
  });
});

test.describe("properties with an address", () => {
  test.use({
    source: `import { LinkButton, List, ListItem, MediaCard, Stack } from "@lesomnus/nox";

export default function Team() {
  return (
    <Stack padding={24}>
      <LinkButton href="/old">Open</LinkButton>
      <List>
        <ListItem title="Ada" />
      </List>
      <MediaCard title="Photo" src="" alt="" href="/old" />
    </Stack>
  );
}
`,
  });
  test("offer the screens of the app", async ({ studio, page }) => {
    await page.route(/__nox\/routes/, (route) =>
      route.fulfill({ json: [{ path: "/people", file: "src/people.tsx" }] }),
    );
    for (const name of ["LinkButton", "ListItem", "MediaCard"]) {
      const before = studio.read();
      await layer(studio, name).click();
      await section(page, "Interaction")
        .getByRole("combobox", { name: "Screen to go to" })
        .click();
      await page.getByRole("option", { name: "people" }).click();
      await expect
        .poll(studio.read)
        .toMatch(new RegExp(`<${name}[^>]*href="/people"`));
      await studio.button("Undo").click();
      await studio.saved(before);
    }
  });
});
