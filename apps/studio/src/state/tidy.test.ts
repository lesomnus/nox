import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Layer } from "../../../../tooling/catalog";
import { applyCommand } from "../source/commands";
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

/** The dark theme of Nox, as a frame measures it. `tidy.spec.ts` compares it with one. */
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
const context: Context = {
  px: (kind, token) => px[kind][token],
  color: (value) => readColor(colors[value] ?? value),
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

describe("tokens", () => {
  it("finds the one that is equal, and the one that is near with its distance", () => {
    expect(
      lines(`<Stack gap={16} padding={14} radius={9999} rowGap={20} />`),
    ).toEqual([
      'n0 token gap: 16 -> "lg" exact',
      'n0 token padding: 14 -> "lg" (2 px more)',
      'n0 token radius: 9999 -> "full" exact',
    ]);
    // 2 px are half of it.
    expect(lines(`<Stack gap={2} padding={32} rowGap={0} />`)).toEqual([]);
    expect(lines(`<Text size={13}>A</Text>`)).toEqual([
      'n0 token size: 13 -> "md" (1 px more)',
    ]);
  });
  it("takes what the file uses, if two are as near, and names the other one", () => {
    const [found] = find(
      screen(`<Stack gap={14}><Stack gap="md" /><Stack gap="md" /></Stack>`),
    );
    expect(found).toMatchObject({
      to: '"md"',
      look: { px: -2 },
      note: "lg is as near.",
    });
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
      "detail.tsx: n16 token paddingX: 10 -> "sm" (2 px less)",
      "gallery.tsx: ",
      "profile.tsx: n0 token gap: 16 -> "lg" exact; n0 token padding: 24 -> "xl" exact; n0 token background: "#232427" -> "raised" (#232427 → #282828); n0 token border: "1px solid #36373b" -> "line" (#36373b → #303030); n1 token gap: 12 -> "md" exact; n9 token gap: 8 -> "sm" exact",
      "search-list.tsx: ",
      "settings.tsx: ",
    ]
  `);
});
