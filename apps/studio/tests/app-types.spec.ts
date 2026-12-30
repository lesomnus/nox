import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { expect, test, type Studio } from "./studio";

const plan = `import type { ReactNode } from "react";

type Action =
  | { kind: "link"; href: string; label: string; after?: string }
  | { kind: "close"; label: string; confirm?: boolean; after?: number };
export function Plan({ name, price, features, action }: {
  name: string;
  price: { amount: number; currency: "EUR" | "USD" };
  features: string[];
  action?: Action;
  children?: ReactNode;
}) {
  return (
    <section>
      <h2>{name}</h2>
      <p id="price">{price.amount} {price.currency}</p>
      <ul>{features.map((f) => <li key={f}>{f}</li>)}</ul>
      <small id="action">{JSON.stringify(action)}</small>
    </section>
  );
}
`;
const source = `import { Icon, Stack } from "@lesomnus/nox";
import { Plan } from "./plan";

export default function Plans({ currency }: { currency: string }) {
  return (
    <Stack gap={8}>
      <Plan
        name="Pro"
        price={{ amount: 12, currency: "EUR" }}
        features={["Fast", "Safe"]}
        action={{ kind: "link", href: "/buy", label: "Go" }}
      />
      <Icon name="search" />
    </Stack>
  );
}
`;
const without = source
  .replace(/ +<Plan[^]*?\/>\n/, "")
  .replace(/import \{ Plan.*\n/, "");
test.use({ source: without, types: true });
/** The component comes after Studio started, as in an editor. */
async function add(studio: Studio) {
  writeFileSync(resolve(dirname(studio.file), "plan.tsx"), plan);
  await studio.writeOutside(source);
  await expect(studio.screen().locator("#action")).toBeVisible();
  await studio.selectLayer(1);
  await expect(studio.field("price amount")).toHaveValue("12", {
    timeout: 60_000,
  });
}

test("the components of this repository have the properties of their types", async ({
  studio,
  page,
}) => {
  await add(studio);
  const inspector = page.getByRole("region", { name: "Properties" });
  await studio.field("price amount").fill("15");
  await studio.field("price amount").press("Enter");
  await studio.saved(source.replace("amount: 12", "amount: 15"));
  await expect(studio.screen().locator("#price")).toHaveText("15 EUR");

  // A name is no icon here, and is one in an Icon.
  const label = (text: RegExp) =>
    inspector.locator(".field-label").filter({ hasText: text });
  await expect(label(/^Name$/)).toHaveCount(1);
  await expect(label(/^Icon$/)).toHaveCount(0);
  // The labels of a list are there as a whole.
  for (const n of [1, 2]) {
    const text = label(new RegExp(`^Item ${n}$`))
      .locator("> *")
      .first();
    await expect(text).toBeVisible();
    const [cut, height] = await text.evaluate((e) => [
      e.scrollWidth > e.clientWidth,
      e.getBoundingClientRect().height,
    ]);
    expect(cut).toBe(false);
    expect(height).toBeLessThan(24);
  }
  await studio.selectLayer(2);
  await expect(label(/^Icon$/)).toHaveCount(1);
});

test("a property that is one of several objects changes from one to another", async ({
  studio,
  page,
}) => {
  await add(studio);
  const action = page.getByRole("group", { name: "Action" });
  const href = action.getByRole("textbox", { name: "Action href" });
  await href.fill("/order");
  await href.press("Enter");
  const ordered = source.replace("/buy", "/order");
  await studio.saved(ordered);

  // What both have stays, and what only the other one has begins empty.
  await studio.choose("action kind", "close");
  const closing = ordered.replace(
    '{ kind: "link", href: "/order", label: "Go" }',
    '{ kind: "close", label: "Go" }',
  );
  await studio.saved(closing);
  await expect(studio.screen().locator("#action")).toHaveText(
    '{"kind":"close","label":"Go"}',
  );
  await expect(href).toHaveCount(0);
  await action.getByRole("button", { name: "Add to action" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Confirm", "After"]);
  await page.getByRole("menuitem", { name: "Confirm" }).click();
  await studio.saved(
    closing.replace('label: "Go" }', 'label: "Go", confirm: false }'),
  );
  await studio.choose("action kind", "link");
  await studio.saved(source.replace("/buy", ""));
  // One step each.
  await page.keyboard.press("Control+z");
  await expect(action.getByText("Confirm")).toBeVisible();
});

test("a member with another type in every one of the objects is edited by the one that is there", async ({
  studio,
  page,
}) => {
  await add(studio);
  const action = page.getByRole("group", { name: "Action" });
  const after = action.getByRole("textbox", { name: "action after" });
  const addAfter = async () => {
    await action.getByRole("button", { name: "Add to action" }).click();
    await page.getByRole("menuitem", { name: "After" }).click();
  };
  await addAfter();
  const link = source.replace('label: "Go" }', 'label: "Go", after: "" }');
  await studio.saved(link);
  await after.fill("5 days");
  await after.press("Enter");
  await studio.saved(link.replace('after: ""', 'after: "5 days"'));

  // The text would be no number, so it does not come along.
  await studio.choose("action kind", "close");
  const close = source.replace(
    '{ kind: "link", href: "/buy", label: "Go" }',
    '{ kind: "close", label: "Go" }',
  );
  await studio.saved(close);
  await addAfter();
  await studio.saved(close.replace('"Go" }', '"Go", after: 0 }'));
  const number = action.getByLabel("action after");
  await number.fill("5");
  await number.press("Enter");
  await studio.saved(close.replace('"Go" }', '"Go", after: 5 }'));
});

test.describe("a property that takes any names", () => {
  const source = `import { Stack } from "@lesomnus/nox";
import { Bars } from "./bars";

export default function Week() {
  return (
    <Stack>
      <Bars values={{ mon: 3 }} />
    </Stack>
  );
}
`;
  test.use({
    source,
    files: {
      "bars.tsx": `export function Bars({ values, labels = {} }: {
  values: Record<string, number>;
  labels?: { [name: string]: string };
}) {
  return (
    <ul>
      {Object.entries(values).map(([k, v]) => (
        <li key={k}>{labels[k] ?? k}: {v}</li>
      ))}
    </ul>
  );
}
`,
    },
  });
  test("gets more of them, each with a value", async ({ studio, page }) => {
    await studio.selectLayer(1);
    const own = (name: string) =>
      page.getByRole("textbox", { name: `Another name in ${name}` });
    await expect(own("values")).toBeVisible({ timeout: 60_000 });
    await expect(own("values")).toHaveAttribute("placeholder", "Another name");
    await own("values").fill("wed day");
    await own("values").press("Enter");
    await expect(page.getByRole("alert")).toHaveText(
      "Type a name of up to 32 characters, without spaces and slashes.",
    );
    await own("values").fill("tue");
    await own("values").press("Enter");
    const more = source.replace("mon: 3 }", "mon: 3, tue: 0 }");
    await studio.saved(more);
    await studio.field("values tue").fill("5");
    await studio.field("values tue").press("Enter");
    const five = more.replace("tue: 0", "tue: 5");
    await studio.saved(five);
    await expect(studio.screen().getByText("tue: 5")).toBeVisible();
    await page.getByRole("button", { name: "Set labels" }).click();
    await own("labels").fill("tue");
    await own("labels").press("Enter");
    const label = page.getByRole("textbox", { name: "Labels tue" });
    await label.fill("Tuesday");
    await label.press("Enter");
    await expect.poll(studio.read).toContain('labels={{ tue: "Tuesday" }}');
    await expect(studio.screen().getByText("Tuesday: 5")).toBeVisible();
  });
});
