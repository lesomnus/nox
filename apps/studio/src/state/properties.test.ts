import { describe, expect, it } from "vitest";
import type { Layer } from "../../../../tooling/catalog";
import { inspect } from "../source/tsx";
import { chordOf } from "../toolbar/chords";
import { readModel } from "./html";
import {
  fitTo,
  type FitOptions,
  listed,
  lookOf,
  pasteReport,
} from "./properties";

const read = (body: string): Layer[] => {
  const source = `import { Alert, Badge, Button, Grid, Image, LayerItem, List, Stack, Stat, Text } from "@lesomnus/nox";\nconst wide = 1;\nexport default () => (\n  <Stack>${body}</Stack>\n);\n`;
  const { wire } = inspect(source, "screen.tsx");
  return readModel(wire, source).layers.slice(1);
};
const one = (body: string) => read(body)[0];
const copied = (body: string) =>
  Object.fromEntries(
    lookOf(one(body)).look.values.map(({ name, value }) => [name, value]),
  );
const fit = (from: string, to: string, options?: FitOptions) =>
  fitTo(one(to), lookOf(one(from)).look, options);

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
  it("has the tone, the size and the signs of a component", () => {
    expect(copied('<Alert tone="danger" title="No">Gone</Alert>')).toEqual({
      tone: "danger",
    });
    expect(copied('<Badge tone="success" size="md" dot>On</Badge>')).toEqual({
      ...{ tone: "success", size: "md", dot: true },
    });
    expect(
      copied('<Stat label="Sales" value="4" delta="1" direction="up" />'),
    ).toEqual({});
    // Only what the other one has, and with the values that it takes.
    const from = '<Badge tone="warning" size="xs" dot>On</Badge>';
    expect(fit(from, '<Alert title="a">b</Alert>').values).toEqual({
      tone: "warning",
    });
    expect(fit(from, "<List dividers />").values).toEqual({});
    expect(fit(from, "<Text>a</Text>").values).toEqual({});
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
    ).toEqual({ "style/opacity": 0.5, gap: "sm" });
    expect(
      fit("<Stack style={{ opacity: 0.5, zIndex: 2 }} />", "<div />").values,
    ).toEqual({ opacity: 0.5, zIndex: 2 });
    // Shown only once it is set.
    expect(fit("<Stack style={{ zIndex: 2 }} />", "<Stack />").values).toEqual({
      "style/zIndex": 2,
    });
  });
  it("has another name and other values there", () => {
    const stack =
      '<Stack radius="md" direction="row" padding="lg" gap="sm" align="center" />';
    const flex = { display: "flex", parent: "block" };
    const html = fit(stack, "<div />", { around: flex });
    expect(html.values).toEqual({
      ...{ borderRadius: "md", flexDirection: "row", padding: 16, gap: 8 },
      alignItems: "center",
    });
    expect(html.changed).toContain("radius became border radius");
    expect(html.changed).toContain("gap sm became 8 px");
    expect(
      fit(
        '<div style={{ borderRadius: "6px", padding: 17, flexDirection: "row" }} />',
        "<Stack />",
      ).values,
    ).toEqual({ radius: "md", padding: 17, direction: "row" });
  });
  it("is nothing that does nothing there", () => {
    const block = { display: "block", parent: "block" };
    const stack = '<Stack gap={8} padding={4} direction="row" />';
    expect(fit(stack, "<p>a</p>", { around: block })).toMatchObject({
      values: { padding: 4 },
      idle: ["direction", "gap"],
    });
    // The display comes along and makes it work.
    expect(
      fit('<div style={{ display: "flex", gap: 8 }} />', "<p>a</p>", {
        around: block,
      }).values,
    ).toEqual({ display: "flex", gap: 8 });
    expect(
      fit("<div style={{ flexGrow: 1 }} />", "<p>a</p>", { around: block })
        .idle,
    ).toEqual(["flex grow"]);
  });
  it("has the size only for the same kind, once it is asked for", () => {
    const from = "<Text width={400} size='sm'>a</Text>";
    expect(fit(from, "<Text>b</Text>")).toMatchObject({
      values: { size: "sm" },
      sizes: ["width"],
    });
    expect(fit(from, "<Text>b</Text>", { sized: true }).values).toEqual({
      ...{ size: "sm", width: 400 },
    });
    expect(fit(from, "<Stack />", { sized: true }).sizes).toEqual(["width"]);
  });
  it("is a rule in the form that somebody wrote", () => {
    const single = "<Stack below={{ width: 480, gap: 4 }} />";
    const list = "<Stack below={[{ width: 480, gap: 4 }]} />";
    expect(fit(single, "<Stack />").values).toEqual({
      below: { width: 480, gap: 4 },
    });
    expect(fit(single, list).values).toEqual({});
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
    expect(fit(from, "<Stack />", { below: true }).missing).toEqual(["below"]);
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
