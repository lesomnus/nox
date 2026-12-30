import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { palette, type Layer } from "../../../../tooling/catalog";
import { applyCommand } from "../source/commands";
import type { EditError } from "../source/error";
import { inspect } from "../source/tsx";
import { readModel } from "./html";
import {
  colorDistance,
  commandsOf,
  findingsIn,
  findUntidy,
  isExact,
  lookText,
  readColor,
  type Context,
  type Finding,
} from "./tidy";

/** The dark theme of Nox, as a frame measures it. */
export const px: Record<string, Record<string, number>> = {
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 },
  radius: { xs: 2, sm: 4, md: 6, lg: 10, xl: 12, full: 9999 },
  fontSize: { xs: 11, sm: 12, md: 14, lg: 15, xl: 20, "2xl": 24 },
  iconSize: { sm: 14, md: 16, lg: 20 },
};
const colors: Record<string, string> = {
  ...{ text: "#ededed", value: "#cccccc", muted: "#a0a0a0", subtle: "#888888" },
  ...{ brand: "#d9ff30", success: "#70b584", danger: "#d06060" },
  ...{ canvas: "#101010", surface: "#181818", raised: "#282828" },
  ...{ field: "#111111", selected: "#303030" },
  ...{ line: "#303030", "line-strong": "#484848" },
};
const named: Record<string, string> = { red: "#ff0000", gray: "#808080" };
const context: Context = {
  px: (kind, token) => px[kind][token],
  color: (value) => readColor(colors[value] ?? named[value] ?? value),
};
const read = (source: string) =>
  readModel(inspect(source).wire, source).layers as Layer[];
const find = (source: string, more: Partial<Context> = {}) =>
  findUntidy(source, read(source), { ...context, ...more });
const screen = (body: string) =>
  `import { Box, Button, Grid, Icon, Image, Stack, Text } from "@lesomnus/nox";\n\nexport default function Screen() {\n  return (\n    ${body}\n  );\n}\n`;
/** What a finding says, in one line. */
const line = (f: Finding) =>
  `${f.layers.join()} ${f.kind} ${f.property}: ${f.has}${f.to ? ` -> ${f.to}` : ""}${isExact(f) ? " exact" : ` (${lookText(f)})`}`;
const lines = (body: string) => find(screen(body)).map(line);
const apply = (source: string, findings: readonly Finding[]) =>
  applyCommand(source, { type: "batch", commands: commandsOf(findings) });

describe("conditions", () => {
  const rule = { value: "32px", when: "from 768px up", by: "md:p-8" };
  const beaten: Context["beaten"] = (layer, name) =>
    /^(style\/)?padding$/.test(name) && !layer.depth ? [rule] : [];
  it("finds a value that wins over a rule for some widths, and applies nothing", () => {
    const source = screen(
      `<div className="md:p-8" style={{ padding: 12 }}><p style={{ padding: 12 }} /></div>`,
    );
    const found = find(source, { beaten });
    expect(found.map(line)).toEqual([
      "h0 condition padding: 12 (it looks different where the rule applies)",
    ]);
    expect(found[0].note).toBe(
      "It wins over md:p-8, which says 32px from 768px up.",
    );
    expect(isExact(found[0])).toBe(false);
    expect(found[0].commands).toEqual([]);
    expect(find(source)).toEqual([]);
  });
  it("finds a property of Nox that does the same", () => {
    const source = screen(`<Stack className="md:p-8" padding="md" />`);
    expect(find(source, { beaten }).map((f) => f.kind)).toEqual(["condition"]);
  });
});

describe("tokens", () => {
  it("finds the one that is equal, and the one that is near with its distance", () => {
    expect(
      lines(`<Stack gap={16} padding={14} radius={9999} rowGap={20} />`),
    ).toEqual([
      'n0 token gap: 16 -> "lg" exact',
      'n0 token padding: 14 -> "lg" (2 px more)',
      'n0 token radius: 9999 -> "full" exact',
      "n0 token rowGap: 20 (it looks different with a token)",
    ]);
    // On small values, 2 px are near although they are a large share.
    expect(
      lines(`<Stack gap={3} padding={2} rowGap={0} columnGap={1} />`),
    ).toEqual([
      'n0 token gap: 3 -> "xs" (1 px more)',
      'n0 token padding: 2 -> "xs" (2 px more)',
      "n0 token columnGap: 1 (it looks different with a token)",
    ]);
    expect(lines(`<Box radius={1} />`)).toEqual([
      'n0 token radius: 1 -> "xs" (1 px more)',
    ]);
    expect(lines(`<Text size={13}>A</Text>`)).toEqual([
      'n0 token size: 13 -> "md" (1 px more)',
    ]);
  });
  it("names the tokens on both sides of a value that none comes near", () => {
    const source = screen(
      `<Stack gap={20} padding={41} radius={30}><Text size={40}>B</Text></Stack>`,
    );
    const found = find(source, {
      px: (kind, token) =>
        token === "xl" && kind === "space" ? 48 : px[kind][token],
    });
    expect(found.map((f) => `${f.property}: ${f.note}`)).toEqual([
      "gap: 20 is between lg (16) and xl (48).",
      "padding: 41 is between lg (16) and xl (48).",
      "radius: 30 is more than xl (12), the largest one.",
      "size: 40 is more than 2xl (24), the largest one.",
    ]);
    // Nobody but the assistant or the person chooses.
    expect(found.some(isExact)).toBe(false);
    expect(commandsOf(found)).toEqual([]);
    expect(found[1].choices).toEqual([
      {
        ...{ to: '"lg"', worth: "16", px: -25 },
        commands: [{ type: "set", id: "n0", name: "padding", value: "lg" }],
      },
      {
        ...{ to: '"xl"', worth: "48", px: 7 },
        commands: [{ type: "set", id: "n0", name: "padding", value: "xl" }],
      },
    ]);
  });
  it("chooses for a style too, and once for a value that several have", () => {
    const source = screen(
      `<Stack style={{ gap: 41 }}><Box padding={50} /><Box padding={50} /><Box padding={50} /></Stack>`,
    );
    const found = find(source).filter((f) => f.choices);
    expect(found.map((f) => [f.kind, f.layers.length])).toEqual([
      ["token", 1],
      ["repeat", 3],
    ]);
    const [{ commands }] = found[0].choices!;
    expect(applyCommand(source, { type: "batch", commands })).toContain(
      '<Stack gap="xl">',
    );
    expect(found[1].choices![0].commands).toHaveLength(3);
  });
  it("takes the larger one of two that are as near, also after others are applied", () => {
    for (const other of ["{12}", '"md"', '"lg"']) {
      const inner = `<Stack gap=${other} />`;
      const [found] = find(screen(`<Stack gap={14}>${inner}${inner}</Stack>`));
      expect(found).toMatchObject({
        to: '"lg"',
        look: { px: 2 },
        note: "md is as near.",
      });
      // Somebody can take the other one.
      expect(found.either).toEqual([
        {
          ...{ to: '"md"', worth: "12" },
          commands: [{ type: "set", id: "n0", name: "gap", value: "md" }],
        },
        {
          ...{ to: '"lg"', worth: "16" },
          commands: [{ type: "set", id: "n0", name: "gap", value: "lg" }],
        },
      ]);
    }
  });
  it("only names a color that is made for the place", () => {
    expect(
      lines(
        `<Box background="#181818" color="#a0a0a0" border="2px dashed #303030"><Text color="#181818">A</Text></Box>`,
      ),
    ).toEqual([
      'n0 token background: "#181818" -> "surface" exact',
      'n0 token border: "2px dashed #303030" -> "2px dashed var(--ui-shade-48)" exact',
      'n0 token color: "#a0a0a0" -> "muted" exact',
    ]);
    expect(lines(`<Box border="1px solid #323232" />`)).toEqual([
      'n0 token border: "1px solid #323232" -> "line" (#323232 → #303030)',
    ]);
    expect(lines(`<Box background="var(--ui-section-background)" />`)).toEqual([
      'n0 token background: "var(--ui-section-background)" -> "surface" exact',
    ]);
    expect(
      lines(`<Box background="var(--mine)" color="currentColor" />`),
    ).toEqual([]);
  });
  it("leaves the choice between equal ones to somebody", () => {
    const twins: typeof px = { ...px, radius: { ...px.radius, xs: 4 } };
    const [found] = find(screen(`<Box radius={4} />`), {
      px: (kind, token) => twins[kind][token],
    });
    expect(found).toMatchObject({ to: "one of xs, sm", commands: [] });
    expect(isExact(found)).toBe(false);
  });
  it("writes the variable of a theme color into the style of an element", () => {
    const source = screen(`<Box><p style={{ color: "#a0a0a0" }}>A</p></Box>`);
    expect(apply(source, find(source))).toContain(
      'style={{ color: "var(--ui-muted)" }}',
    );
  });
  it("tells how far colors are from each other", () => {
    const [a, b, c] = ["#181818", "#1a1a1a", "#ededed"].map(
      (c) => readColor(c)!,
    );
    expect(colorDistance(a, b)).toBeLessThan(0.02);
    expect(colorDistance(a, c)).toBeGreaterThan(0.5);
    expect(readColor("rgb(24 24 24 / 50%)")).toEqual({
      ...{ r: 24, g: 24, b: 24 },
      a: 0.5,
    });
    expect(readColor("#12345")).toBeUndefined();
  });
});

describe("style", () => {
  it("moves what the component has a property for", () => {
    const source = screen(
      `<Stack style={{ padding: 16, gap: 14, alignItems: "center", boxShadow: "0 1px 2px #000" }}><Text style={{ color: "#a0a0a0", fontWeight: 600 }}>A</Text></Stack>`,
    );
    const found = find(source);
    expect(found.map(line)).toEqual([
      'n0 property style/alignItems: "center" -> align="center" exact',
      "n0 property style/gap: 14 -> gap=14 exact",
      'n0 token gap: 14 -> "lg" (2 px more)',
      'n0 property style/padding: 16 -> padding="lg" exact',
      'n1 property style/color: "#a0a0a0" -> color="muted" exact',
      'n1 property style/fontWeight: 600 -> weight="semibold" exact',
    ]);
    const exact = apply(source, found.filter(isExact));
    expect(exact).toMatch(/style=\{\{ boxShadow: "0 1px 2px #000" \}\}/);
    expect(exact).toContain("gap={14}");
    expect(exact).toContain('<Text color="muted" weight="semibold">');
    // The rest is found again, and nothing exact.
    expect(find(exact).map(line)).toEqual([
      'n0 token gap: 14 -> "lg" (2 px more)',
    ]);
    expect(apply(source, found)).toContain('gap="lg"');
  });
  it("says why a property might not look the same", () => {
    const doubt = (body: string) =>
      find(screen(body)).flatMap((f) =>
        f.kind === "property" ? [isExact(f) ? "exact" : lookText(f)] : [],
      );
    expect(doubt(`<Box className="card" style={{ padding: 30 }} />`)).toEqual([
      "a class of the element can win over a property",
    ]);
    expect(doubt(`<Box style={{ paddingTop: 30, padding: 40 }} />`)).toEqual([
      "the style also has paddingTop",
      "the style also has padding",
    ]);
    expect(doubt(`<Box paddingX={50} style={{ padding: 30 }} />`)).toEqual([
      "paddingX would win over padding",
    ]);
    expect(
      doubt(`<Stack below={{ width: 9, gap: 2 }} style={{ gap: 30 }} />`),
    ).toEqual(["the rules for narrow widths would apply again"]);
    expect(
      doubt(`<Box style={{ ...rest, padding: 30 }} />`).filter(
        (d) => d === "exact",
      ),
    ).toEqual([]);
    const sized = `<Box style={{ width: 318 }} />`;
    expect(doubt(`<Stack direction="row">${sized}</Stack>`)).toEqual([
      "a fixed size does not shrink",
    ]);
    expect(doubt(`<Stack>${sized}</Stack>`)).toEqual(["exact"]);
    expect(doubt(sized)).toEqual(["a fixed size does not shrink in a row"]);
  });
  it("leaves alone what code decides and what means something else", () => {
    expect(
      lines(
        `<Box style={{ padding: size }}><Icon name="add" style={{ width: 20 }} /><Grid style={{ justifyContent: "end" }} /></Box>`,
      ),
    ).toEqual([]);
    expect(lines(`<Box {...rest} padding={16} />`)).toEqual([]);
  });
  it("tells what a class of the element says already", () => {
    const [found] = find(
      screen(`<p className="note" style={{ padding: 30 }}>A</p>`),
      { declared: () => [{ name: "padding", value: "30px" }] },
    );
    expect(found).toMatchObject({ kind: "class", property: "padding" });
    expect(isExact(found)).toBe(false);
  });
});

describe("what does nothing", () => {
  it("removes values that apply anyway", () => {
    expect(
      lines(
        `<Stack direction="column" gap={0} align="center"><Text variant="body">A</Text><Image alt="" fit="cover" /></Stack>`,
      ),
    ).toEqual([
      'n0 default direction: "column" -> nothing, it is the default exact',
      "n0 default gap: 0 -> nothing, it is the default exact",
      'n1 default variant: "body" -> nothing, it is the default exact',
      'n2 default fit: "cover" -> nothing, it is the default exact',
    ]);
    const [found] = find(screen(`<Stack className="row" gap={0} />`));
    expect(isExact(found)).toBe(false);
  });
  it("takes away a wrapper around one element", () => {
    const source = screen(
      `<Stack gap="md"><Box><Stack gap="sm"><Text>A</Text></Stack></Box><Text>B</Text></Stack>`,
    );
    const found = find(source);
    expect(found.map(line)).toEqual([
      "n1 wrapper : <Box> -> only what is inside exact",
    ]);
    expect(apply(source, found)).not.toContain("<Box>");
    const look = (body: string) =>
      find(screen(body)).flatMap((f) =>
        f.kind === "wrapper" ? [isExact(f)] : [],
      );
    // Text would lose the line that it is in, and a row stretches its children.
    expect(look(`<Stack><Box><Text>A</Text></Box></Stack>`)).toEqual([false]);
    expect(
      look(`<Stack direction="row"><Box><Stack gap="sm" /></Box></Stack>`),
    ).toEqual([false]);
    expect(look(`<Stack><Box>A<Stack /></Box></Stack>`)).toEqual([]);
    expect(look(`<Stack><Box>{a}<Stack /></Box></Stack>`)).toEqual([]);
    expect(look(`<Stack><Box key="a"><Stack /></Box></Stack>`)).toEqual([]);
    // Only the outer one of two at a time.
    expect(look(`<Stack><Box><Box><Stack /></Box></Box></Stack>`)).toEqual([
      true,
    ]);
  });
});

describe("what a component brings", () => {
  it("removes a style that says it again", () => {
    expect(
      lines(
        `<Stack gap="sm" style={{ display: "flex", flexDirection: "column", alignItems: "stretch", justifyContent: "flex-end" }}><Text variant="title" style={{ fontWeight: 600 }}>A</Text></Stack>`,
      ),
    ).toEqual([
      'n0 default style/display: "flex" -> nothing, Stack does it anyway exact',
      'n0 default style/flexDirection: "column" -> nothing, it is the default exact',
      'n0 default style/alignItems: "stretch" -> nothing, it is the default exact',
      'n0 property style/justifyContent: "flex-end" -> justify="end" exact',
      "n1 default style/fontWeight: 600 -> nothing, the variant title has it exact",
    ]);
    const source = screen(`<Stack gap="sm" style={{ gap: 0 }} />`);
    expect(apply(source, find(source))).toContain("<Stack />");
  });
  it("names a style against it, which only somebody can judge", () => {
    const found = find(
      screen(
        `<Stack><Button style={{ marginTop: 10, padding: "12px" }}>A</Button><Text style={{ marginTop: 8 }}>B</Text><Card style={{ padding: 20, borderRadius: 12, margin: 0 }} /></Stack>`,
      ).replace("Box,", "Box, Card,"),
    );
    expect(found.map((f) => `${f.kind} ${f.property} ${f.note}`)).toEqual([
      "override style/marginTop The gap of the Stack around it makes the distances.",
      "override style/padding Button brings its own, so that all of them look alike.",
      "override style/marginTop The gap of the Stack around it makes the distances.",
      "override style/padding Card brings its own. Its bodyPadding is for what is inside.",
      "override style/borderRadius Card brings its own, so that all of them look alike.",
    ]);
    expect(found.flatMap((f) => f.commands)).toEqual([]);
    expect(lines(`<Button style={{ padding: size, margin: 0 }} />`)).toEqual(
      [],
    );
  });
});

describe("colors and sizes that are there anyway", () => {
  it("removes one instead of writing it again", () => {
    expect(
      lines(
        `<Stack><Text style={{ color: "#f0f0f0" }}>A</Text><Text color="#ededed">B</Text><Text variant="muted" color="#a0a0a0">C</Text><p style={{ color: "#ededed" }}>D</p></Stack>`,
      ),
    ).toEqual([
      'n1 default style/color: "#f0f0f0" -> nothing (#f0f0f0 → #ededed)',
      'n2 default color: "#ededed" -> nothing, it has this color anyway exact',
      'n3 default color: "#a0a0a0" -> nothing, it has this color anyway exact',
      'h0 default color: "#ededed" -> nothing, it has this color anyway exact',
    ]);
  });
  it("keeps it where something else can be around", () => {
    const muted = `<Stack color="muted"><Text color="#ededed">A</Text></Stack>`;
    expect(lines(muted)).toEqual(['n1 token color: "#ededed" -> "text" exact']);
    const button = `<Button><Text color="#ededed">A</Text></Button>`;
    expect(lines(button)).toEqual([
      'n1 token color: "#ededed" -> "text" exact',
    ]);
    // What the frame says counts.
    const [found] = find(screen(muted), {
      around: () => ({ color: readColor("#ededed") }),
    });
    expect(found).toMatchObject({ kind: "default", look: "same" });
  });
  it("knows the size of a title", () => {
    const at = (fontSize: number, size: number) =>
      find(
        screen(`<Text variant="title" style={{ fontSize: ${size} }}>A</Text>`),
        {
          around: () => ({ fontSize }),
        },
      ).map(line);
    expect(at(14, 21)).toEqual([
      "n0 default style/fontSize: 21 -> nothing, it has this size anyway exact",
    ]);
    expect(at(14, 22)).toEqual([
      "n0 default style/fontSize: 22 -> nothing (1 px less)",
    ]);
    expect(at(10, 22)).toEqual([
      "n0 property style/fontSize: 22 -> size=22 exact",
      'n0 token size: 22 -> "2xl" (2 px more)',
    ]);
  });
});

it("takes a color by its name for the one of the theme that is meant", () => {
  const [, found] = find(screen(`<Text style={{ color: "red" }}>A</Text>`));
  expect(found).toMatchObject({
    ...{ to: '"danger"', worth: "#d06060" },
    look: { from: "#ff0000", to: "#d06060" },
  });
  expect(lines(`<Box color="inherit" background="transparent" />`)).toEqual([]);
});

it("splits a padding for the height and the width", () => {
  expect(lines(`<Box style={{ padding: "8px 16px" }} />`)).toEqual([
    'n0 property style/padding: "8px 16px" -> paddingY="sm" paddingX="lg" exact',
  ]);
  const source = screen(`<Box padding="9px 40px" />`);
  const found = find(source);
  expect(found.map(line)).toEqual([
    'n0 property padding: "9px 40px" -> paddingY=9 paddingX=40 exact',
    'n0 token padding: "9px 40px" -> paddingY="sm" paddingX=40 (1 px less)',
  ]);
  expect(apply(source, found)).toMatch(
    /<Box paddingX=\{40\} paddingY="sm" \/>/,
  );
  expect(lines(`<Box padding="1px 2px 3px 4px" />`)).toEqual([]);
});

it("says that values which differ become the same", () => {
  const found = find(
    screen(
      `<Stack><Box background="#222222" /><Box background="#262626" /><Box background="#262626" /></Stack>`,
    ),
  );
  expect(found.map((f) => f.note)).toEqual([
    "Also #262626 would be raised then.",
    "Also #222222 would be raised then.",
    "Also #222222 would be raised then.",
  ]);
  expect(found.some(isExact)).toBe(false);
});

it("finds a color that several have, wherever they say it", () => {
  const found = find(
    screen(
      `<Stack><Text style={{ color: "#7c5cff" }}>A</Text><Text color="#7c5cff">B</Text><p style={{ color: "#7c5cff" }}>C</p><Button style={{ color: "#7c5cff" }}>D</Button></Stack>`,
    ),
  );
  expect(found.filter((f) => f.kind === "repeat")).toMatchObject([
    { layers: ["n1", "n2", "h0", "n3"], property: "color", has: '"#7c5cff"' },
  ]);
});

it("has nothing against a token that several have", () => {
  const box = `<Box background="raised" />`;
  expect(lines(`<Stack>${box}${box}${box}</Stack>`)).toEqual([]);
});

it("tells about what is there several times", () => {
  const p = `<p style={{ color: "#123456", fontSize: 30 }}>A</p>`;
  const found = find(
    screen(
      `<Stack gap={40}><Stack gap={40} /><Box padding={40} />${p}${p}</Stack>`,
    ),
  );
  expect(found).toMatchObject([
    { kind: "repeat", layers: ["n0", "n1", "n2"], property: "gap, padding" },
    { kind: "repeat", layers: ["h0", "h1"], property: "style" },
  ]);
  expect(found.some(isExact)).toBe(false);
});

it("is about the selection with everything in it", () => {
  const source = screen(
    `<Stack gap={16}><Stack gap={8}><Text variant="body">A</Text></Stack></Stack>`,
  );
  const layers = read(source);
  const all = findUntidy(source, layers, context);
  const at = (...ids: string[]) =>
    findingsIn(all, layers, ids).map((f) => f.layers[0]);
  expect(at()).toEqual(["n0", "n1", "n2"]);
  expect(at("n1")).toEqual(["n1", "n2"]);
  expect(at("n2")).toEqual(["n2"]);
});

/** Every screen of the examples and what the consumer example shows. */
const screens = [
  "examples/studio-app/src/screens",
  "examples/studio-app/src/components",
  "examples/studio-tailwind/src/screens",
  "examples/studio-tailwind/src/components",
  "apps/studio/fixtures",
].flatMap((dir) =>
  readdirSync(dir)
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => `${dir}/${name}`),
);
const rough = readFileSync("apps/studio/src/state/tidy.rough.txt", "utf8");
it("never writes what it would call a default", () => {
  const scoped = (source: string, findings: readonly Finding[]) => {
    const layers = read(source);
    const commands = commandsOf(findings).map((c) => {
      const scope = layers.find((l) => "id" in c && l.id === c.id)?.scope;
      return scope ? { ...c, scope } : c;
    });
    return commands.length
      ? applyCommand(source, { type: "batch", commands })
      : source;
  };
  const bodies = [
    `<Stack style={{ flexDirection: "column", flexWrap: "nowrap", gap: 0, justifyContent: "flex-start" }} />`,
    `<Grid style={{ alignItems: "stretch", gap: 0 }} />`,
    `<Stack direction="row" style={{ flexDirection: "column" }}><Text style={{ color: "#ededed", fontWeight: 400 }}>A</Text></Stack>`,
  ];
  for (const source of [
    ...[rough, ...bodies.map(screen)],
    ...screens.map((path) => readFileSync(path, "utf8")),
  ])
    for (const choose of [isExact, () => true]) {
      const next = scoped(source, find(source).filter(choose));
      const again = find(next).filter((f) => f.kind === "default");
      expect(again.filter(isExact).map(line)).toEqual([]);
      if (choose !== isExact) expect(again.map(line)).toEqual([]);
    }
}, 60_000);
it("finds what is rough on a screen that somebody made by hand", () => {
  expect(find(rough).map(line)).toMatchInlineSnapshot(`
    [
      "n1 default direction: "column" -> nothing, it is the default exact",
      "n1 token gap: 16 -> "lg" exact",
      "n1 token padding: 24 -> "xl" exact",
      "n2 property style/color: "#f0f0f0" -> color="#f0f0f0" exact",
      "n2 token color: "#f0f0f0" -> "text" (#f0f0f0 → #ededed)",
      "n2 property style/fontSize: 22 -> size=22 exact",
      "n2 token size: 22 -> "2xl" (2 px more)",
      "n3 default style/display: "flex" -> nothing, Stack does it anyway exact",
      "n3 property style/gap: 13 -> gap=13 exact",
      "n3 token gap: 13 -> "md" (1 px less)",
      "n3 property style/padding: 15 -> padding=15 exact",
      "n3 token padding: 15 -> "lg" (1 px more)",
      "n3 property style/backgroundColor: "#1a1a1a" -> background="#1a1a1a" exact",
      "n3 token background: "#1a1a1a" -> "surface" (#1a1a1a → #181818)",
      "n3 property style/borderRadius: 8 -> radius=8 exact",
      "n3 token radius: 8 -> "lg" (2 px more)",
      "n4 property style/color: "#7c5cff" -> color="#7c5cff" exact",
      "n4,n5,n6,n7,h0 repeat color: "#7c5cff" (it depends on what they become)",
      "n5 property style/color: "#7c5cff" -> color="#7c5cff" exact",
      "n7 default as: "span" -> nothing, it is the default exact",
      "n7 property style/color: "#7c5cff" -> color="#7c5cff" exact",
      "n8 wrapper : <Box> -> only what is inside exact",
      "n10 token gap: 7 -> "sm" (1 px more)",
      "n11 override style/marginTop: 10 (it looks different without)",
      "n11 override style/padding: 12 (it looks different without)",
      "n13 token gap: 11 -> "md" (1 px more)",
      "n13 property style/alignItems: "center" -> align="center" exact",
      "n14 wrapper : <Box> -> only what is inside (what is inside is laid out by the parent then)",
      "n15 token gap: 4 -> "xs" exact",
      "n15 token padding: 9 -> "sm" (1 px less)",
      "n15 token background: "#222222" -> "raised" (#222222 → #282828)",
      "n16 property style/fontWeight: 600 -> weight="semibold" exact",
      "n17 default variant: "body" -> nothing, it is the default exact",
      "n17 property style/fontSize: 12 -> size="sm" exact",
      "n18 property style/width: 120 -> width=120 (a fixed size does not shrink)",
      "n18 property style/height: 40 -> height=40 exact",
      "n18 property style/background: "#262626" -> background="#262626" exact",
      "n18 token background: "#262626" -> "raised" (#262626 → #282828)",
      "n19 token padding: 8 -> "sm" exact",
      "n19 property style/flexGrow: 1 -> grow=1 exact",
      "n19 property style/padding: 16 -> padding="lg" exact",
      "n19 property style/border: "1px solid #333333" -> border="1px solid #333333" exact",
      "n19 token border: "1px solid #333333" -> "line" (#333333 → #303030)",
      "n20 property style/textAlign: "right" -> align="end" (a Text with this property is a block)",
      "n21 default gap: 0 -> nothing, it is the default exact",
      "n22 wrapper : <Box> -> only what is inside exact",
      "n23 token padding: 20 (it looks different with a token)",
      "x1 override style/padding: 20 (it looks different without)",
      "x1 override style/borderRadius: 12 (it looks different without)",
      "n29 token gap: 12 -> "md" exact",
      "n29 property style/padding: "8px 16px" -> paddingY="sm" paddingX="lg" exact",
      "n30 property style/width: "100%" -> width="100%" (a Text with this property is a block)",
      "n30 property style/color: "#9a9a9a" -> color="#9a9a9a" exact",
      "n30 token color: "#9a9a9a" -> "muted" (#9a9a9a → #a0a0a0)",
      "n31 property style/width: "100%" -> width="100%" (a Text with this property is a block)",
      "n31 property style/color: "#9a9a9a" -> color="#9a9a9a" exact",
      "n31 token color: "#9a9a9a" -> "muted" (#9a9a9a → #a0a0a0)",
      "n32 override style/padding: 16 (it looks different without)",
      "n34 token gap: 12 -> "md" exact",
      "n34 override style/marginTop: 16 (it looks different without)",
      "n35 property style/color: "red" -> color="red" exact",
      "n35 token color: "red" -> "danger" (#ff0000 → #d06060)",
    ]
  `);
});
it("has little to say about the examples, and what is exact applies as it is", () => {
  const all = screens.map((path) => {
    const source = readFileSync(path, "utf8");
    const found = find(source);
    const exact = found.filter(isExact);
    if (exact.length) {
      // Rows of a list are changed in all of them, after the person agreed.
      const scoped = commandsOf(exact).map((c) => {
        const layer = read(source).find((l) => "id" in c && l.id === c.id);
        const scope = layer?.scope;
        return scope ? { ...c, scope } : c;
      });
      const next = applyCommand(source, {
        type: "batch",
        commands: scoped,
      });
      expect(find(next).filter(isExact)).toEqual([]);
    }
    return `${path.split("/").at(-1)}: ${found.map(line).join("; ")}`;
  });
  expect(all).toMatchInlineSnapshot(`
    [
      "account.tsx: n1 token gap: 16 -> "lg" exact; n1 token padding: 8 -> "sm" exact",
      "invoice.tsx: n0 token padding: 16 -> "lg" exact",
      "orders.tsx: n0 token padding: 12 -> "md" exact; n2 token gap: 8 -> "sm" exact",
      "welcome.tsx: ",
      "card.tsx: ",
      "info-row.tsx: ",
      "plan-badge.tsx: ",
      "projects.tsx: ",
      "project-row.tsx: ",
      "detail.tsx: n16 token paddingX: 10 -> "md" (2 px more)",
      "gallery.tsx: n18 token paddingY: 2 -> "xs" (2 px more); n21 token paddingY: 2 -> "xs" (2 px more)",
      "profile.tsx: n0 token gap: 16 -> "lg" exact; n0 token padding: 24 -> "xl" exact; n0 token background: "#232427" -> "raised" (#232427 → #282828); n0 token border: "1px solid #36373b" -> "line" (#36373b → #303030); n0 token radius: 20 (it looks different with a token); n1 token gap: 12 -> "md" exact; n2 token gap: 2 -> "xs" (2 px more); n9 token gap: 8 -> "sm" exact",
      "search-list.tsx: ",
      "settings.tsx: n12 token gap: 2 -> "xs" (2 px more); n18 token gap: 2 -> "xs" (2 px more)",
    ]
  `);
});

it("has nothing to say about what Studio inserts itself", () => {
  let inserted = 0;
  const untidy = palette.flatMap(({ id }) => {
    let source: string;
    try {
      const command = { type: "insert", id: "n0", name: id } as const;
      source = String(applyCommand(screen("<Stack>\n    </Stack>"), command));
    } catch (e) {
      // Parts such as a cell of a table have no place there.
      if ((e as EditError).code === "unavailable_component") return [];
      throw e;
    }
    inserted++;
    return find(source).map((f) => `${id}: ${line(f)}`);
  });
  expect(inserted).toBeGreaterThan(40);
  expect(untidy).toEqual([]);
});

describe("components", () => {
  const file = (
    body: string,
    rest = "",
  ) => `import { Stack, Text } from "@lesomnus/nox";

function Price() {
  return <Text>12</Text>;
}
function PlanCard() {
  return (
    <Stack>
      <Price />
    </Stack>
  );
}
${rest}
export default function Plans() {
  return <Stack>${body}</Stack>;
}
`;
  const unused = (source: string) => {
    const model = readModel(inspect(source).wire, source);
    const { layers, components } = model;
    return findUntidy(source, layers, context, components).filter(
      (f) => f.kind === "unused",
    );
  };
  it("names those that nothing uses any more, and applies nothing", () => {
    const found = unused(file("<Text>A</Text>"));
    // Price is only in the other one.
    expect(found.map((f) => f.note)).toEqual([
      "Price is no longer used.",
      "PlanCard is no longer used.",
    ]);
    expect(found.some(isExact)).toBe(false);
    expect(commandsOf(found)).toEqual([]);
    expect(unused(file("<Text>A</Text>", "// The old PlanCard"))).toHaveLength(
      2,
    );
  });
  it("leaves those that something uses, also by its name in code", () => {
    expect(unused(file("<PlanCard />"))).toEqual([]);
    expect(unused(file("", "const cards = { plan: PlanCard };"))).toEqual([]);
    expect(unused(file("", "export { PlanCard };"))).toEqual([]);
  });
});

it("leaves the type of a button, which Studio writes itself", () => {
  const source = `import { Button } from "@lesomnus/nox";
export default () => <Button type="button">Go</Button>;
`;
  const layers = read(source);
  expect(findUntidy(source, layers, context)).toEqual([]);
  const type = layers[0].fields.find((f) => f.name === "type");
  expect(type).toMatchObject({ value: "button" });
  expect(type).not.toHaveProperty("default");
  const item = palette.find((p) => p.component === "Button")!;
  expect(item.snippet("Button")).toContain('type="button"');
});
