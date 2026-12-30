import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  componentNames,
  infoOf,
  palette,
  paletteItem,
  type NodeCommand,
} from "../../../../tooling/catalog";
import {
  adoptCatalog,
  type CatalogData,
} from "../../../../tooling/catalog/adopt";
import { catalogData } from "../../../../tooling/catalog/data";
import { applyCommand } from "../source/commands";
import { inspect } from "../source/tsx";
import { readModel } from "./html";
import { lintSource } from "./lint";
import { fits, fitsRoot, homeless, refusal } from "./nesting";

// What Nox had at da2171a, before the layout primitives, by the list of its public API.
const COMPONENTS = new Set(
  "Layer LayerItem AspectRatio Image Stack Box Text Grid GridItem Spacer Divider Icon Container".split(
    " ",
  ),
);
const PROPS = new Set(
  "width height minWidth maxWidth minHeight maxHeight grow shrink basis alignSelf justifySelf".split(
    " ",
  ),
);
const uses = (code: string) =>
  [...COMPONENTS].some((name) => new RegExp(`<${name}\\b`).test(code));

const fixtures = "apps/studio/fixtures/";
const screens = readdirSync(fixtures).filter((f) => f.endsWith(".tsx"));
const offered = palette.map((p) => p.id);

describe("an app with an older version of Nox", () => {
  beforeAll(() => {
    const data = JSON.parse(JSON.stringify(catalogData())) as CatalogData;
    const theirs = {
      ...data,
      components: data.components
        .filter((c) => !COMPONENTS.has(c.name))
        .map((c) =>
          c.name === "FormField"
            ? { ...c, fields: c.fields.filter((f) => !PROPS.has(f.name)) }
            : c,
        ),
      presets: data.presets
        .filter(
          (p) => !COMPONENTS.has(p.component ?? p.name) && !uses(p.template),
        )
        .map(({ starter, ...p }) =>
          starter && !uses(starter) ? { ...p, starter } : p,
        ),
    };
    adoptCatalog(theirs as CatalogData);
  });

  it("does not offer what is missing there", () => {
    for (const name of COMPONENTS) {
      expect(infoOf(name)).toBeUndefined();
      expect(paletteItem(name)).toBeUndefined();
    }
    expect(palette.length).toBeGreaterThan(10);
    expect(palette.length).toBeLessThan(offered.length);
    for (const { component, snippet, starter = "" } of palette) {
      expect(componentNames).toContain(component);
      expect(uses(snippet(component) + starter)).toBe(false);
    }
    const props = infoOf("FormField")!.props;
    expect(Object.keys(props)).toContain("label");
    expect(Object.keys(props).filter((name) => PROPS.has(name))).toEqual([]);
  });

  it.each(screens)("shows %s all the same", (file) => {
    const source = readFileSync(fixtures + file, "utf8");
    const { wire } = inspect(source, file);
    const { layers } = readModel(wire, source);
    expect(layers.length).toBeGreaterThan(0);
    expect(() => lintSource(source, layers)).not.toThrow();
    for (const name of [...COMPONENTS, "Button", "div", "nox.preset.row"]) {
      expect(() => homeless(layers, name)).not.toThrow();
      expect(() => fitsRoot(layers, name)).not.toThrow();
      for (const layer of layers) {
        expect(() => refusal(layers, layer, name)).not.toThrow();
        expect(() => fits(layers, layers[0], layer)).not.toThrow();
      }
    }
  });

  it("marks what a file uses anyway, and edits the rest", () => {
    const source = `import { Button, FormField, Stack } from "@lesomnus/nox";
export default () => (
  <Stack gap={8}>
    <Button type="button">Go</Button>
    <FormField label="Name" width={80} />
  </Stack>
);
`;
    const { layers } = readModel(inspect(source, "a.tsx").wire, source);
    const [stack, button, field] = layers;
    expect(stack).toMatchObject({ name: "Stack", external: true });
    expect(field.fields.some((f) => f.name === "width")).toBe(false);
    const run = (command: NodeCommand) => () => applyCommand(source, command);
    expect(
      run({ type: "set", id: button.id, name: "content", value: "Stop" })(),
    ).toBe(source.replace(">Go<", ">Stop<"));
    expect(run({ type: "insert", id: stack.id, name: "Text" })).toThrow(
      "This component cannot be added here.",
    );
    expect(
      run({ type: "set", id: field.id, name: "width", value: 90 }),
    ).toThrow();
  });
});
