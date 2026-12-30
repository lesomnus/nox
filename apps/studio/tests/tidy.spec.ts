import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { format, resolveConfig } from "prettier";
import { tidyItems } from "../agent/tidy";
import { expect, test, type Studio } from "./studio";

const source = `import { Box, Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack direction="column" gap={14} padding={24} width={400}>
      <Stack style={{ gap: 8, padding: 16, boxShadow: "0 1px 2px #000" }}>
        <Text style={{ color: "#a0a0a0" }}>Lin Park</Text>
        <Text variant="body">Designer</Text>
      </Stack>
      <Box>
        <Stack gap="sm" background="#1a1a1a">
          <Text>Seoul</Text>
        </Stack>
      </Box>
    </Stack>
  );
}
`;
/** What of it leaves the screen as it is. */
const exact = `import { Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack gap={14} padding="xl" width={400}>
      <Stack gap="sm" padding="lg" style={{ boxShadow: "0 1px 2px #000" }}>
        <Text color="muted">Lin Park</Text>
        <Text>Designer</Text>
      </Stack>
      <Stack gap="sm" background="#1a1a1a">
        <Text>Seoul</Text>
      </Stack>
    </Stack>
  );
}
`;
const tidied = exact
  .replace("gap={14}", 'gap="lg"')
  .replace("#1a1a1a", "surface");
test.use({ source, agent: "scripted" });

const parts = (page: Page) => {
  const tidy = page.getByRole("region", { name: "Tidy" });
  const box = page.getByRole("region", { name: "Ask the assistant" });
  return {
    tidy,
    toggle: tidy.getByRole("button", { name: /^Tidy · / }),
    in: (name: string) => tidy.getByRole("button", { name, exact: true }),
    box,
    field: page.getByRole("textbox", { name: "Ask about the selection" }),
    save: box.getByRole("button", { name: "Save", exact: true }),
  };
};
const isClean = async (text: string) =>
  expect(
    await format(text, {
      ...(await resolveConfig("apps/studio/fixtures/profile.tsx")),
      parser: "typescript",
    }),
  ).toBe(text);

/** Every computed style and the place of what somebody sees, without the names of Nox. */
const looks = (studio: Studio) =>
  studio
    .screen()
    .locator("[data-nox-node]")
    .evaluateAll((nodes) =>
      nodes
        // The wrapper goes away, and nothing of it can be seen.
        .filter((node) => !node.matches("[data-nox-node=n4]:has(> div)"))
        .map((node) => {
          const { x, y, width, height } = node.getBoundingClientRect();
          const css = getComputedStyle(node);
          const styles = [...css]
            .filter((name) => !name.startsWith("--"))
            // What was in the wrapper is an item of the column now. There, 0 is called auto.
            .map((name) =>
              `${name}: ${css.getPropertyValue(name)}`.replace(
                /^(min-(?:height|block-size)): auto$/,
                "$1: 0px",
              ),
            );
          return { text: node.textContent, x, y, width, height, styles };
        }),
    );

/** Where each text is and how it looks, which containers do not change. */
const seen = (studio: Studio) =>
  studio
    .screen()
    .locator("[data-nox-node]")
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => [...node.childNodes].some((n) => n.nodeType === 3))
        .map((node) => {
          const { x, y, width, height } = node.getBoundingClientRect();
          const { color, font, letterSpacing } = getComputedStyle(node);
          const at = [x, y, width, height].map((v) => Math.round(v * 10));
          return { text: node.textContent, at, color, font, letterSpacing };
        }),
    );

test("what is exact is applied without the assistant, as one step, and the screen stays", async ({
  studio,
  page,
}) => {
  const { tidy, toggle, in: button } = parts(page);
  await expect(toggle).toHaveText("Tidy · 9");
  await toggle.click();
  const group = (name: string) => tidy.getByRole("group", { name });
  // Each line has the name and the text of its layer, and says what changes.
  await expect(group("Styles with a property")).toContainText(
    "Text" + "Lin Park",
  );
  const near = group("Raw values with a token");
  await expect(near).toContainText("14→lg (16)");
  await expect(near).toContainText("2 px more");
  await expect(near).toContainText("around “Seoul”");
  const rows = tidy.getByRole("listitem");
  await expect(rows).toHaveCount(9);
  await tidy.getByRole("radio", { name: "Exact · 7" }).check();
  await expect(rows).toHaveCount(7);
  await tidy.getByRole("radio", { name: "Changes · 2" }).check();
  await expect(rows).toHaveCount(2);
  await rows.first().hover();
  await expect(page.locator(".hover")).toContainText("Stack");
  await tidy.getByRole("radio", { name: "All" }).check();
  const before = await looks(studio);
  await button("Apply 7 exact ones").click();
  await studio.saved(exact);
  await isClean(exact);
  expect(await looks(studio)).toEqual(before);
  await expect(toggle).toHaveText("Tidy · 2");
  await expect(button("Ask the assistant for 2")).toBeVisible();
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+z");
  await studio.saved(source);
});

test("one row after the other is applied with Enter or its button", async ({
  studio,
  page,
}) => {
  const { tidy, toggle, in: button } = parts(page);
  await toggle.click();
  const near = tidy.getByRole("group", { name: "Raw values with a token" });
  const rows = tidy.locator(".tidy-row");
  // A color that comes near one says which, and needs no question.
  const color = near.getByRole("listitem").filter({ hasText: "#1a1a1a" });
  await color.getByRole("button", { name: /^Apply to Background/ }).click();
  const first = source.replace("#1a1a1a", "surface");
  await studio.saved(first);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(toggle).toHaveText("Tidy · 8");
  // It was the last one of its group, so the next group follows.
  await expect(rows.nth(2)).toBeFocused();
  // Two tokens are as near, so Enter leads to both.
  await near.getByRole("listitem").first().locator(".tidy-row").focus();
  await page.keyboard.press("Enter");
  const small = near.getByRole("button", { name: /^md \(12\) for Gap/ });
  await expect(small).toBeFocused();
  await expect(small).toHaveText("md (12)");
  await near.getByRole("button", { name: /^lg \(16\) for Gap/ }).click();
  const second = first.replace("gap={14}", 'gap="lg"');
  await studio.saved(second);
  await expect(toggle).toHaveText("Tidy · 7");
  await expect(rows.first()).toBeFocused();
  await expect(near.getByText("24→xl (24)")).toBeVisible();
  await page.keyboard.press("Enter");
  const third = second.replace("padding={24}", 'padding="xl"');
  await studio.saved(third);
  await expect(toggle).toHaveText("Tidy · 6");
  await expect(rows.first()).toBeFocused();
  // Each of them is a step.
  await page.locator(".viewport").focus();
  for (const text of [second, first, source]) {
    await page.keyboard.press("Control+z");
    await studio.saved(text);
  }
  await expect(button("Apply 7 exact ones")).toBeVisible();
});

test("a group is applied as one step", async ({ studio, page }) => {
  const { tidy, toggle } = parts(page);
  await toggle.click();
  const group = tidy.getByRole("group", { name: "Styles with a property" });
  await group.getByRole("button", { name: /^Apply \d in Styles/ }).click();
  await expect(group).toHaveCount(0);
  // The list goes ahead of the file.
  await expect.poll(studio.read).not.toBe(source);
  const tidied = studio.read();
  expect(tidied).toContain(
    '<Stack gap="sm" padding="lg" style={{ boxShadow: "0 1px 2px #000" }}>',
  );
  expect(tidied).toContain('<Text color="muted">Lin Park</Text>');
  expect(tidied).toContain("gap={14} padding={24}");
  await studio.saved(tidied);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+z");
  await studio.saved(source);
});

test("the assistant does the rest, and the person reviews and saves it", async ({
  studio,
  page,
}) => {
  const { toggle, in: button, box, save } = parts(page);
  await toggle.click();
  await button("Apply 7 exact ones").click();
  await studio.saved(exact);
  await button("Ask the assistant for 2").click();
  await expect(save).toBeVisible({ timeout: 20_000 });
  await expect(box).toContainText("I tidied up 2 of 2 values.");
  await expect(studio.node(0)).toHaveCSS("gap", "16px");
  await box.getByRole("button", { name: "more" }).click();
  await expect(box).toContainText("Changes the look");
  await expect(box).not.toContainText("Exact");
  expect(studio.read()).toBe(exact);
  await save.click();
  await studio.saved(tidied);
  await isClean(tidied);
  await expect(toggle).toHaveCount(0);
});

test("asks for the rest only, while what is exact waits for the person", async ({
  studio,
  page,
}) => {
  const { toggle, in: button, box, save } = parts(page);
  await studio.selectLayer(0);
  await toggle.click();
  await button("Ask the assistant for the other 2").click();
  await expect(save).toBeVisible({ timeout: 20_000 });
  await expect(box).toContainText("I tidied up 2 of 2 values.");
  await save.click();
  await studio.saved(
    source.replace("gap={14}", 'gap="lg"').replace("#1a1a1a", "surface"),
  );
});

test("a request in words has everything, in groups", async ({
  studio,
  page,
}) => {
  const { box, field, save } = parts(page);
  await page.getByRole("region", { name: "Canvas" }).focus();
  await page.keyboard.press("Control+k");
  await expect(field).toBeFocused();
  await box.getByRole("button", { name: "Tidy this screen" }).click();
  await expect(save).toBeVisible({ timeout: 20_000 });
  await expect(box).toContainText("I tidied up 9 of 9 values.");
  await box.getByRole("button", { name: "more" }).click();
  await expect(box).toContainText("Exact");
  await expect(box).toContainText("Changes the look");
  await save.click();
  await studio.saved(tidied);
});

test("is about the selected layer and what is in it, and leads to it", async ({
  studio,
  page,
}) => {
  const { tidy, toggle } = parts(page);
  await studio.selectLayer(1);
  await expect(toggle).toHaveText("Tidy · 4");
  await toggle.click();
  await tidy.locator(".tidy-row", { hasText: "#a0a0a0" }).click();
  await expect(studio.layers().nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(toggle).toHaveText("Tidy · 1");
  // The list is still open.
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await studio.selectLayer(6);
  await expect(toggle).toHaveCount(0);
});

test.describe("without an assistant", () => {
  test.use({ agent: "off" });
  test("only what is exact is offered", async ({ studio, page }) => {
    const { tidy, toggle, in: button } = parts(page);
    await toggle.click();
    await expect(tidy.getByRole("button", { name: /assistant/ })).toHaveCount(
      0,
    );
    await button("Apply 7 exact ones").click();
    await studio.saved(exact);
    await expect(toggle).toHaveText("Tidy · 2");
    // The other two change the look, and each has a way of its own.
    await expect(tidy.getByRole("button", { name: /^Apply/ })).toHaveCount(1);
    await expect(tidy.getByRole("button", { name: /for Gap/ })).toHaveCount(2);
  });
});

/** What somebody made in a hurry. See `state/tidy.rough.txt`. */
const rough = readFileSync("apps/studio/src/state/tidy.rough.txt", "utf8");
for (const [width, theme] of [
  [320, "Light"],
  [960, "Light"],
  [960, "Dark"],
] as const)
  test.describe(`a rough screen at ${width} px, ${theme}`, () => {
    test.use({ source: rough, agent: "off" });
    test("looks the same after what is exact", async ({ studio, page }) => {
      test.slow();
      const { toggle, tidy } = parts(page);
      const bar = page.getByRole("toolbar", { name: "Studio" });
      await bar.getByRole("radio", { name: String(width) }).check();
      await studio.button("Theme").click();
      await page
        .getByRole("group", { name: "Studio theme" })
        .getByRole("menuitemcheckbox", { name: theme })
        .click();
      await expect(studio.screen().locator("html")).toHaveAttribute(
        "data-ui-theme",
        theme.toLowerCase(),
      );
      await expect(studio.screen().locator("html")).toHaveJSProperty(
        "clientWidth",
        width,
      );
      await toggle.click();
      const before = await seen(studio);
      const apply = tidy.getByRole("button", { name: /^Apply \d+ exact/ });
      await apply.click();
      await expect.poll(studio.read).not.toBe(rough);
      await studio.saved(studio.read());
      expect(await seen(studio)).toEqual(before);
      await isClean(studio.read());
      await page.locator(".viewport").focus();
      await page.keyboard.press("Control+z");
      await studio.saved(rough);
    });
  });

test.describe("what only somebody can decide", () => {
  const plans = `import { Stack, Text } from "@lesomnus/nox";

function PlanCard() {
  return <Text>Plan</Text>;
}

export default function Plans() {
  return (
    <Stack gap={20} padding={3}>
      <Text>Plans</Text>
    </Stack>
  );
}
`;
  test.use({ source: plans });
  test("a value between two tokens, and a component that nothing uses", async ({
    studio,
    page,
  }) => {
    const { tidy, toggle, in: button, box } = parts(page);
    await expect(toggle).toHaveText("Tidy · 3");
    await toggle.click();
    const values = tidy.getByRole("group", { name: "Raw values with a token" });
    await expect(values).toContainText("20 is between lg (16) and xl (24).");
    await expect(values).toContainText("3→xs (4)");
    await expect(
      tidy.getByRole("group", { name: "Not used any more" }),
    ).toContainText("PlanCard is no longer used.");
    // Nothing of it is applied without anybody looking at it.
    await expect(
      tidy.getByRole("button", { name: /^Apply .*(exact|in )/ }),
    ).toHaveCount(0);
    await expect(
      values.getByRole("button", { name: /for Gap of Stack/ }),
    ).toHaveText(["lg (16)", "xl (24)"]);
    await expect(
      values.getByRole("button", { name: /^Apply to Padding/ }),
    ).toBeVisible();
    await button("Ask the assistant for 3").click();
    await expect(box).toContainText("I tidied up 1 of 3 values.", {
      timeout: 20_000,
    });
    expect(studio.read()).toBe(plans);
  });
  test("the person takes one of two, and asks about a single one", async ({
    studio,
    page,
  }) => {
    const { tidy, toggle, box } = parts(page);
    await toggle.click();
    await tidy
      .getByRole("button", { name: /^xl \(24\) for Gap of Stack/ })
      .click();
    await studio.saved(plans.replace("gap={20}", 'gap="xl"'));
    await expect(toggle).toHaveText("Tidy · 2");
    await tidy
      .getByRole("group", { name: "Not used any more" })
      .getByRole("button", { name: /^Ask the assistant about/ })
      .click();
    await expect(box).toContainText("I tidied up 0 of 1 values.", {
      timeout: 20_000,
    });
  });
});

test.describe("rows of a list", () => {
  const list = `import { Stack, Text } from "@lesomnus/nox";

export default function Names() {
  return (
    <Stack gap="sm">
      {["Lin", "Noor"].map((name) => (
        <Stack key={name} gap={12}>
          <Text>{name}</Text>
        </Stack>
      ))}
    </Stack>
  );
}
`;
  test.use({ source: list, agent: "off" });
  test("change after the person agreed", async ({ studio, page }) => {
    const { toggle, in: button } = parts(page);
    await toggle.click();
    await button("Apply the exact one").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await studio.saved(list);
    await dialog.getByRole("button", { name: "Change all 2 rows" }).click();
    await studio.saved(list.replace("gap={12}", 'gap="md"'));
  });
});

test.describe("a class of the element", () => {
  test.use({
    source: `import { Stack } from "@lesomnus/nox";
import styles from "./profile.module.css";

export default function Note() {
  return (
    <Stack gap="sm">
      <p className={styles.note} style={{ padding: 30 }}>
        Note
      </p>
    </Stack>
  );
}
`,
    files: { "profile.module.css": ".note {\n  padding: 30px;\n}\n" },
  });
  test("says what its style says again", async ({ studio, page }) => {
    await expect(studio.layers()).toHaveCount(2);
    const { tidy, toggle, in: button } = parts(page);
    await expect(toggle).toHaveText("Tidy · 1");
    await toggle.click();
    await expect(tidy).toContainText("the class says it");
    // Another rule could win, so somebody has to look.
    await expect(button("Ask the assistant for 1")).toBeVisible();
    await expect(
      tidy.getByRole("button", { name: /^Apply .*exact/ }),
    ).toHaveCount(0);
    await tidy.getByRole("button", { name: /^Apply to/ }).click();
    await expect.poll(studio.read).toContain("<p className={styles.note}>");
  });
});

test.describe("an agent from outside", () => {
  test.use({ agent: "off" });
  test("gets what was found with the request", async ({ studio, page }) => {
    const { toggle, in: button } = parts(page);
    await studio.button("Assistant").click();
    const config = JSON.parse(
      await page.getByLabel("MCP configuration", { exact: true }).innerText(),
    ).mcpServers["nox-studio"];
    const [{ Client }, { StdioClientTransport }] = await Promise.all([
      import("@modelcontextprotocol/client"),
      import("@modelcontextprotocol/client/stdio"),
    ]);
    const env = { ...(process.env as Record<string, string>), ...config.env };
    const client = new Client({ name: "outside", version: "1" });
    await client.connect(new StdioClientTransport({ ...config, env }));
    const use = async (name: string, args: Record<string, unknown> = {}) => {
      const { content } = await client.callTool({ name, arguments: args });
      return JSON.parse((content as { text: string }[])[0].text);
    };
    try {
      await use("studio_documents");
      await page.getByRole("combobox", { name: "Agent" }).click();
      await page.getByRole("option", { name: "AI agent" }).click();
      await page.getByRole("tab", { name: "Properties" }).click();
      await toggle.click();
      const waiting = use("studio_task", { wait_seconds: 30 });
      await button("Ask the assistant for the other 2").click();
      const { request, context, may_change } = await waiting;
      expect(request).toContain("Tidy the rest of this screen");
      const items = tidyItems(context);
      expect(items.map((i) => i.has)).toEqual(["14", '"#1a1a1a"']);
      const { path } = may_change.targets[0];
      const { revision } = await use("studio_read", { path });
      const commands = items.flatMap((i) => i.commands);
      await use("studio_edit", { path, revision, commands });
      await use("studio_commit", { note: "Tidied up." });
      await page
        .getByRole("button", { name: "Save", exact: true })
        .first()
        .click();
      await studio.saved(
        source.replace("gap={14}", 'gap="lg"').replace("#1a1a1a", "surface"),
      );
    } finally {
      await client.close();
    }
  });
});
