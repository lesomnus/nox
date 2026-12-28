import { describe, expect, it } from "vitest";
import type { Layer } from "../../../../tooling/catalog";
import { inspect } from "../source/tsx";
import { chordOf } from "../toolbar/chords";
import { readModel } from "./html";
import { fitTo, listed, lookOf, pasteReport } from "./properties";

const read = (body: string): Layer[] => {
  const source = `import { Button, Grid, Image, LayerItem, Stack, Text } from "@lesomnus/nox";\nconst wide = 1;\nexport default () => (\n  <Stack>${body}</Stack>\n);\n`;
  const { wire } = inspect(source, "screen.tsx");
  return readModel(wire, source).layers.slice(1);
};
const one = (body: string) => read(body)[0];
const copied = (body: string) =>
  Object.fromEntries(
    lookOf(one(body)).look.values.map(({ name, value }) => [name, value]),
  );
const fit = (from: string, to: string, below?: boolean) =>
  fitTo(one(to), lookOf(one(from)).look, below);

describe("what is copied", () => {
  it("is how a component looks, and not what it says or where it lies", () => {
    expect(
      copied(
        '<Text as="h2" id="a" size="sm" color="muted" align="center" data-nox-name="Title" aria-label="x">Hi</Text>',
      ),
    ).toEqual({ size: "sm", color: "muted", align: "center" });
    expect(
      copied('<LayerItem x={4} y={8} anchor="top-left" padding={3} />'),
    ).toEqual({ padding: 3 });
    expect(copied('<Button variant="solid" disabled>Go</Button>')).toEqual({
      variant: "solid",
    });
    expect(copied('<Image src="/a.png" alt="" fit="cover" />')).toEqual({
      fit: "cover",
    });
  });
  it("has rules, tracks and styles as they are", () => {
    expect(
      copied(
        '<Grid columns={["1fr", 80]} below={[{ width: 480, columns: 1 }]} style={{ opacity: 0.5 }} className="card" />',
      ),
    ).toEqual({
      columns: ["1fr", 80],
      below: [{ width: 480, columns: 1 }],
      "style/opacity": 0.5,
      className: "card",
    });
  });
  it("is the style and the classes of an element", () => {
    expect(
      copied(
        '<a href="/x" title="t" className="link" style={{ padding: 4, opacity: 0.5 }}>x</a>',
      ),
    ).toEqual({ className: "link", padding: 4, opacity: 0.5 });
    expect(
      copied(
        '<img src="a.png" alt="" width={20} style={{ width: "50%", height: 9 }} />',
      ),
    ).toEqual({ "style/width": "50%", "style/height": 9 });
  });
  it("tells what only code knows", () => {
    const { look, code } = lookOf(one("<Stack gap={wide} padding={4} />"));
    expect(look.values.map((v) => v.name)).toEqual(["padding"]);
    expect(code).toEqual(["gap"]);
  });
});

describe("what another layer takes", () => {
  it("is what it has a property for", () => {
    const { values, missing } = fit(
      "<Stack gap={8} padding={4} background='surface' />",
      "<Text>Hi</Text>",
    );
    expect(values).toEqual({});
    expect(missing).toEqual(["gap", "padding", "background"]);
  });
  it("means the same there", () => {
    expect(fit('<Text align="center">a</Text>', "<Stack />").missing).toEqual([
      "align",
    ]);
    expect(
      fit('<Stack align="center" justify="space-between" />', "<Grid />"),
    ).toMatchObject({ values: { align: "center" }, other: ["justify"] });
  });
  it("can be said with another name", () => {
    expect(
      fit("<div style={{ opacity: 0.5, gap: 8 }} />", "<Stack />").values,
    ).toEqual({ "style/opacity": 0.5, gap: 8 });
    expect(
      fit("<Stack style={{ opacity: 0.5, zIndex: 2 }} />", "<div />").values,
    ).toEqual({ opacity: 0.5, zIndex: 2 });
    // Shown only once it is set.
    expect(fit("<Stack style={{ zIndex: 2 }} />", "<Stack />").values).toEqual({
      "style/zIndex": 2,
    });
  });
  it("leaves out what is the same, and what applies anyway", () => {
    expect(
      fit(
        '<Stack gap={8} align="stretch" />',
        '<Stack gap={8} align="center" />',
      ),
    ).toMatchObject({ values: { align: undefined }, fits: ["gap", "align"] });
  });
  it("is not what code decides", () => {
    expect(fit("<Stack gap={8} />", "<Stack gap={wide} />")).toMatchObject({
      values: {},
      code: ["gap"],
    });
  });
  it("has rules only between two of a kind", () => {
    const from = "<Stack below={[{ width: 480, gap: 4 }]} />";
    expect(fit(from, "<Stack />").values).toEqual({
      below: [{ width: 480, gap: 4 }],
    });
    expect(fit(from, "<Grid />").other).toEqual(["below"]);
    expect(fit(from, "<Stack />", true).missing).toEqual(["below"]);
  });
});

it("says what was pasted and what was not", () => {
  const button = {
    name: "Button",
    fit: fit("<Stack gap={8} />", "<Button>Go</Button>"),
  };
  const stack = { name: "Stack", fit: fit("<Stack gap={8} />", "<Stack />") };
  expect(pasteReport([stack])).toBe("Pasted 1 property.");
  expect(pasteReport([stack, button, button])).toBe(
    "Pasted 1 property; Button has no gap.",
  );
  expect(pasteReport([button])).toBe("Nothing was pasted; Button has no gap.");
  expect(listed(["a", "b", "c"])).toBe("a, b and c");
  expect(listed(["a", "b", "c", "d"])).toBe("a, b and 2 more");
});

it("reads a chord by its key, whatever Alt makes of it", () => {
  const press = (code: string, held: object, graph = false) =>
    chordOf({
      ...{ code, ctrlKey: false, metaKey: false },
      ...{ altKey: false, shiftKey: false },
      ...held,
      getModifierState: () => graph,
    });
  expect(press("KeyC", { metaKey: true, altKey: true })).toBe("Mod+Alt+KeyC");
  expect(press("KeyL", { ctrlKey: true, shiftKey: true })).toBe(
    "Mod+Shift+KeyL",
  );
  expect(press("KeyC", { ctrlKey: true, altKey: true }, true)).toBe("");
});
