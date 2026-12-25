import type { Page } from "@playwright/test";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { build, createServer, preview } from "vite";
import { expect, test, type Studio } from "./studio";

// The example screens of the repository, which Storybook and `examples/consumer` show as well.
const names = ["profile", "search-list", "detail", "settings", "gallery"];
const fixture = (name: string) =>
  readFileSync(`apps/studio/fixtures/${name}.tsx`, "utf8");
const widths = [320, 480, 960];
const consumer = resolve("examples/consumer/vite.config.ts");

/** Position and size of every element below another one. */
const measure = (root: Element) => {
  const origin = root.getBoundingClientRect();
  return [...root.querySelectorAll("*")]
    .filter((node) => !node.closest("svg, canvas"))
    .map((node) => {
      const r = node.getBoundingClientRect();
      return [r.x - origin.x, r.y - origin.y, r.width, r.height]
        .map((value) => value.toFixed(1))
        .join(" ");
    });
};

/** Shows the file that Studio edits in an ordinary React app, and measures it at each width. */
async function standalone(page: Page, file: string) {
  const root = dirname(file);
  writeFileSync(
    join(root, "index.html"),
    '<!doctype html><div id="root"></div><script type="module" src="/main.tsx"></script>',
  );
  writeFileSync(
    join(root, "main.tsx"),
    `import { createRoot } from "react-dom/client";
import "@lesomnus/nox/styles.css";
import ${JSON.stringify(resolve("examples/consumer/screens.css"))};
import Screen from "./profile";
createRoot(document.getElementById("root")!).render(<div data-frame=""><Screen /></div>);`,
  );
  const server = await createServer({
    configFile: consumer,
    mode: "source",
    logLevel: "error",
    root,
    cacheDir: join(root, ".vite"),
    server: { host: "127.0.0.1", port: 0, fs: { allow: [resolve(".")] } },
  });
  try {
    await server.listen();
    await page.goto(server.resolvedUrls!.local[0]);
    const frame = page.locator("[data-frame]");
    await frame.locator("> *").first().waitFor();
    const result: string[][] = [];
    for (const width of widths) {
      await frame.evaluate((node, width) => {
        (node as HTMLElement).style.width = `${width}px`;
      }, width);
      result.push(await still(page, () => frame.evaluate(measure)));
    }
    return result;
  } finally {
    await server.close();
  }
}

/**
 * Measures until nothing moves any more, such as after a font has loaded. Components follow a new
 * width only when the browser draws, and a fast machine can measure twice before that.
 */
async function still(page: Page, take: () => Promise<string[]>) {
  const later = async () => {
    await page.waitForTimeout(200);
    await page.evaluate(
      () =>
        new Promise((drawn) =>
          requestAnimationFrame(() => requestAnimationFrame(drawn)),
        ),
    );
    return take();
  };
  let last = await later();
  await expect
    .poll(async () => {
      const before = last;
      last = await later();
      return last.join() === before.join();
    })
    .toBe(true);
  return last;
}

async function sameLayout(studio: Studio, context = studio.page.context()) {
  await studio.button("Compare widths").first().click();
  await studio.loaded();
  const other = await context.newPage();
  const expected = await standalone(other, studio.file);
  await other.close();
  for (const [index, width] of widths.entries())
    await expect
      .poll(() => studio.screen(index).locator("#root").evaluate(measure), {
        message: `${width}px`,
      })
      .toEqual(expected[index]);
  return expected;
}

for (const name of names)
  test.describe(name, () => {
    test.use({ source: fixture(name) });
    test("has the same layout as in an app, and opening it changes nothing", async ({
      studio,
    }) => {
      const before = statSync(studio.file).mtimeMs;
      const layout = await sameLayout(studio);
      expect(layout[0].length).toBeGreaterThan(10);
      expect(layout[0]).not.toEqual(layout[2]);
      await studio.layers().first().click();
      await studio.page.keyboard.press("Enter");
      expect(studio.read()).toBe(fixture(name));
      expect(statSync(studio.file).mtimeMs).toBe(before);
    });
  });

test("confirming a value that is already there writes nothing", async ({
  studio,
}) => {
  const before = statSync(studio.file).mtimeMs;
  await studio.selectLayer(0);
  await studio.field("gap").fill("16");
  await studio.field("gap").press("Enter");
  await studio.page.keyboard.press("Control+z");
  await studio.page.waitForTimeout(500);
  expect(statSync(studio.file).mtimeMs).toBe(before);
});

const change = (source: string, ...edits: [string, string][]) =>
  edits.reduce((text, [from, to]) => {
    expect(text).toContain(from);
    return text.replace(from, () => to);
  }, source);
/** The layer whose tag is on the first line that contains this text. */
async function pick(studio: Studio, line: string) {
  const number = studio
    .read()
    .slice(0, studio.read().indexOf(line))
    .split("\n");
  await studio.page
    .locator(`[role="treeitem"][title$=", line ${number.length}"]`)
    .first()
    .click();
}

test.describe("the profile", () => {
  const source = fixture("profile");
  test.use({ source });
  test("is resized, aligned and reordered", async ({ studio, page }) => {
    await pick(studio, "<Stack\n      width={420}");
    await studio.dragBy(studio.button("Resize right"), -40, 0);
    await page.mouse.up();
    let text = change(source, ["width={420}", "width={380}"]);
    await studio.saved(text);
    await pick(studio, '<Stack direction="row" align="center" gap={12}>');
    await page.getByRole("radio", { name: "Align top left" }).click();
    text = change(text, [
      'align="center" gap={12}',
      'align="start" gap={12} justify="start"',
    ]);
    await studio.saved(text);
    await pick(studio, "<Divider decorative />");
    await page.keyboard.press("Control+]");
    const divider = "      <Divider decorative />\n";
    text = change(
      text,
      [divider, ""],
      ["    </Stack>\n  );", `${divider}    </Stack>\n  );`],
    );
    await studio.saved(text);
    await sameLayout(studio);
  });
});

test.describe("search and list", () => {
  const source = fixture("search-list");
  test.use({ source });
  test("change without touching data and events", async ({ studio, page }) => {
    await pick(studio, '<Text variant="subheading">Projects');
    await page.getByRole("textbox", { name: "Content" }).fill("All projects");
    await page.keyboard.press("Enter");
    let text = change(source, [
      '"subheading">Projects<',
      '"subheading">All projects<',
    ]);
    await studio.saved(text);
    await pick(studio, "<Spacer />");
    await page.keyboard.press("Control+]");
    text = change(
      text,
      ["          <Spacer />\n", ""],
      [
        "          </Text>\n        </Stack>",
        "          </Text>\n          <Spacer />\n        </Stack>",
      ],
    );
    await studio.saved(text);
    await pick(studio, "<Stack width={960}");
    await studio.field("height").fill("600");
    await studio.field("height").press("Enter");
    text = change(text, ["height={560}", "height={600}"]);
    await studio.saved(text);
    await sameLayout(studio);
  });
});

test.describe("the detail page", () => {
  const source = fixture("detail");
  test.use({ source });
  test("keeps what somebody typed while its sections change", async ({
    studio,
    page,
  }) => {
    await page.getByRole("radio", { name: "Preview" }).click();
    const name = studio.screen().getByLabel("Display name");
    await name.fill("Noor Aziz");
    await page.getByRole("radio", { name: "Design" }).click();
    await pick(studio, '<Section aria-labelledby="detail-activity">');
    await page.keyboard.press("Control+[");
    await expect
      .poll(() => studio.read().indexOf('"detail-activity"'))
      .toBeLessThan(source.indexOf('"detail-profile"') + 1);
    await expect(name).toHaveValue("Noor Aziz");
    const lines = (text: string) => text.split("\n").sort();
    expect(lines(studio.read())).toEqual(lines(source));
    await page.keyboard.press("Control+z");
    await studio.saved(source);
  });
});

test.describe("the gallery", () => {
  const source = fixture("gallery");
  test.use({ source });
  test("moves a badge and spaces a split and wrapping tags", async ({
    studio,
    page,
  }) => {
    // The whole gallery is in view when it opens, which can make a pixel smaller.
    await page.keyboard.press("Control+0");
    await pick(studio, '<LayerItem\n            anchor="top-right"');
    await studio.field("x").fill("16");
    await studio.field("x").press("Enter");
    const text = change(source, ["x={8}", "x={16}"]);
    await studio.saved(text);
    await expect
      .poll(async () => {
        const badge = await studio.box(studio.screen().getByText("In review"));
        const photo = await studio.box(
          studio.screen().getByAltText("Mountains below a low sun"),
        );
        // The padding of the badge is 8 pixels.
        return Math.round(photo.x + photo.width - (badge.x + badge.width) - 8);
      })
      .toBe(16);
    await sameLayout(studio);
  });
});

test.describe("a title with an action, a split and tags", () => {
  const source = `import { Box, Button, Grid, Stack, Text } from "@lesomnus/nox";

const tags = ["Landscape", "Evening", "Print ready", "Needs credit", "Spring"];

export default function Arrangements() {
  return (
    <Stack gap={16} padding={16}>
      <Stack direction="row" align="center" gap={8}>
        <Text as="h2" variant="heading" width="fill" truncate>
          Mountains at dusk, first selection for the spring campaign
        </Text>
        <Box width={96}>
          <Button type="button">Share</Button>
        </Box>
      </Stack>
      <Grid
        columns={["1fr", "2fr"]}
        gap={12}
        below={{ width: 480, columns: 1 }}
      >
        <Box padding={8} background="raised">
          One
        </Box>
        <Box padding={8} background="selected">
          Two
        </Box>
      </Grid>
      <Stack direction="row" wrap rowGap={8} columnGap={4}>
        {tags.map((tag) => (
          <Box key={tag} paddingX={8} radius="full" background="raised">
            <Text size="sm">{tag}</Text>
          </Box>
        ))}
      </Stack>
    </Stack>
  );
}
`;
  test.use({ source });
  const width = async (studio: Studio, index: number) =>
    studio.node(index).evaluate((node) => (node as HTMLElement).offsetWidth);

  test("the action keeps its width and the title gives way", async ({
    studio,
    page,
  }) => {
    await page.keyboard.press("Control+0");
    const title = await width(studio, 2);
    await pick(studio, "<Box width={96}>");
    await studio.dragBy(studio.button("Resize right"), 40, 0);
    await page.mouse.up();
    let text = change(source, ["width={96}", "width={136}"]);
    await studio.saved(text);
    await expect.poll(() => width(studio, 3)).toBe(136);
    await expect.poll(() => width(studio, 2)).toBe(title - 40);
    await pick(studio, '<Stack direction="row" align="center" gap={8}>');
    await studio.field("gap").fill("20");
    await studio.field("gap").press("Enter");
    text = change(text, ['"center" gap={8}', '"center" gap={20}']);
    await studio.saved(text);
    await expect.poll(() => width(studio, 2)).toBe(title - 52);
    await sameLayout(studio);
  });

  test("the split gets another ratio and another breakpoint", async ({
    studio,
    page,
  }) => {
    await page
      .getByRole("toolbar", { name: "Studio" })
      .getByRole("radio", { name: "960" })
      .check();
    await pick(studio, "<Grid\n");
    const columns = page.getByRole("group", { name: "Columns" });
    await columns
      .getByRole("spinbutton", { name: "columns track 2" })
      .fill("3fr");
    await page.keyboard.press("Enter");
    let text = change(source, ['"2fr"', '"3fr"']);
    await studio.saved(text);
    await expect
      .poll(async () => (await width(studio, 7)) / (await width(studio, 6)))
      .toBeCloseTo(3, 1);
    await studio.field("rule 1 width").fill("600");
    await studio.field("rule 1 width").press("Enter");
    text = change(text, ["width: 480", "width: 600"]);
    await studio.saved(text);
    const layout = await sameLayout(studio);
    // One column at 480 pixels now, which was not so before.
    expect(layout[1]).not.toEqual(layout[2]);
    await expect
      .poll(async () =>
        studio
          .node(5, 1)
          .evaluate(
            (node) =>
              getComputedStyle(node as never).gridTemplateColumns.split(" ")
                .length,
          ),
      )
      .toBe(1);
  });

  test("the lines and the tags get other gaps", async ({ studio, page }) => {
    await pick(studio, '<Stack direction="row" wrap');
    await studio.field("rowGap").fill("14");
    await studio.field("rowGap").press("Enter");
    let text = change(source, ["rowGap={8}", "rowGap={14}"]);
    await studio.saved(text);
    await studio.field("columnGap").fill("10");
    await studio.field("columnGap").press("Enter");
    text = change(text, ["columnGap={4}", "columnGap={10}"]);
    await studio.saved(text);
    await sameLayout(studio);
    const gaps = await studio.node(8, 0).evaluate((node) => {
      const boxes = [...(node as unknown as Element).children].map((child) =>
        child.getBoundingClientRect(),
      );
      const found = { row: new Set<number>(), column: new Set<number>() };
      boxes.slice(1).forEach((box, i) => {
        const before = boxes[i];
        if (box.top === before.top)
          found.column.add(Math.round(box.left - before.right));
        else found.row.add(Math.round(box.top - before.bottom));
      });
      return { row: [...found.row], column: [...found.column] };
    });
    expect(gaps).toEqual({ row: [14], column: [10] });
    await page.keyboard.press("Control+z");
    await studio.saved(change(text, ["columnGap={10}", "columnGap={4}"]));
  });
});

test.describe("presets", () => {
  const start = `import { Stack } from "@lesomnus/nox";

export default function Board() {
  return (
    <Stack gap={12} padding={12}>
    </Stack>
  );
}
`;
  test.use({ source: start });
  test("write what a person would write", async ({ studio, page }) => {
    for (const name of ["Row", "Wrap", "Center", "Split 1:2"]) {
      const before = studio.read();
      await studio.selectLayer(0);
      await page.keyboard.press("/");
      const field = page.getByRole("combobox", { name: "Find a component" });
      await field.fill(name);
      await page.getByRole("option", { name }).first().click();
      await expect.poll(studio.read).not.toBe(before);
      await expect(studio.page.locator(".save-state")).toContainText("Saved");
    }
    await studio.saved(
      change(
        start,
        ["{ Stack }", "{ Stack, Grid }"],
        [
          "    </Stack>",
          `      <Stack direction="row" align="center" gap="sm" />
      <Stack direction="row" wrap rowGap="sm" columnGap="xs" />
      <Stack align="center" justify="center" height={160} />
      <Grid
        columns={["1fr", "2fr"]}
        gap="md"
        below={{ width: 480, columns: 1 }}
      />
    </Stack>`,
        ],
      ),
    );
  });
});

test("a built app has no editor in it, and its events and keys work", async ({
  page,
}) => {
  const outDir = mkdtempSync(resolve("apps/studio/.screen-"));
  try {
    const options = {
      configFile: consumer,
      mode: "source",
      logLevel: "error" as const,
      build: { outDir, emptyOutDir: true },
    };
    const result = await build({ ...options, build: { ...options.build } });
    const outputs = [result]
      .flat()
      .flatMap((r) => ("output" in r ? r.output : []));
    const modules = outputs.flatMap((o) =>
      o.type === "chunk" ? o.moduleIds : [],
    );
    expect(modules.some((id) => id.endsWith("fixtures/detail.tsx"))).toBe(true);
    expect(
      modules.filter((id) =>
        /apps\/studio\/(?!fixtures)|\/tooling\/|node_modules\/(typescript|vite|@anthropic-ai|@modelcontextprotocol)\//.test(
          id,
        ),
      ),
    ).toEqual([]);
    const server = await preview({
      ...options,
      preview: { host: "127.0.0.1", port: 0 },
    });
    try {
      await page.goto(
        server.resolvedUrls!.local[0] + "screens.html?screen=detail",
      );
      await page.getByLabel("Display name").fill("Noor Aziz");
      await page.keyboard.press("Tab");
      await expect(page.getByLabel("Locale")).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.getByLabel("Bio")).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Shift+Tab");
      await expect(page.getByRole("button", { name: "Save" })).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByText("Saved Noor Aziz")).toBeVisible();
    } finally {
      await server.close();
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});
