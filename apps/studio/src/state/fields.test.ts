import { describe, expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { readModel, sourceName } from "./html";
import { partName, splitName } from "./parts";
import { isRun, keepEdges, runsOf } from "./runs";

const read = (body: string) => {
  const source = `import { Stack } from "@lesomnus/nox";\nconst wide = 1;\nexport default () => (\n  ${body}\n);\n`;
  const { wire } = inspect(source, "screen.tsx");
  const { layers } = readModel(wire, source);
  return (name: string, layer = 0) =>
    layers[layer].fields.find((f) => f.name === name);
};

describe("inline styles", () => {
  it("are fields of their own, next to the attributes", () => {
    const field = read(
      '<p className="a" style={{ padding: 4, width: wide, tabSize: 2 }}>Text</p>',
    );
    expect(field("className")?.value).toBe("a");
    expect(field("padding")).toMatchObject({ value: 4 });
    expect(field("width")).toMatchObject({ locked: "wide" });
    expect(field("fontSize")?.value).toBeUndefined();
    expect(field("style")).toBeUndefined();
    // Nothing edits it, but it does not get lost.
    expect(field("style/tabSize")?.locked).toBe("2");
  });
  it("stay locked as a whole if code decides", () => {
    const field = read("<p style={wide ? {} : undefined}>Text</p>");
    expect(field("style")?.locked).toContain("wide");
    expect(field("padding")).toBeUndefined();
  });
  it("give way to an attribute of the same name", () => {
    const field = read(
      '<img alt="" width={20} style={{ width: "50%" }} src="a.png" />',
    );
    expect(field("width")?.value).toBe(20);
    expect(field("style/width")?.value).toBe("50%");
  });
  it("lead back into the attribute", () => {
    const layer = (name: string, html = true) => ({ name, html }) as never;
    expect(sourceName(layer("p"), "width")).toBe("style/width");
    expect(sourceName(layer("img"), "width")).toBe("width");
    expect(sourceName(layer("p"), "className")).toBe("className");
    expect(sourceName(layer("Stack", false), "width")).toBe("width");
  });
});

describe("names of parts", () => {
  it("survive the way there and back", () => {
    const name = partName("below", 0, "columns", 1);
    expect(name).toBe("below/0/columns/1");
    expect(splitName(name)).toEqual({
      name: "below",
      path: [0, "columns", 1],
    });
    expect(splitName("gap")).toEqual({ name: "gap", path: [] });
  });
});

describe("runs of text", () => {
  it("keep the spaces that separate them from their neighbors", () => {
    expect(keepEdges(" and ", "or")).toBe(" or ");
    expect(keepEdges("Hello ", "  Bye ")).toBe("Bye ");
    expect(keepEdges("   ", "x")).toBe("   x");
  });
  it("are told from other properties", () => {
    expect(isRun("content.2")).toBe(true);
    expect(isRun("content")).toBe(false);
    const source =
      "export default ({ name }) => <p>Hello {name}, welcome</p>;\n";
    const { layers } = readModel(inspect(source, "a.tsx").wire, source);
    expect(runsOf(layers[0]).map((f) => f.value ?? f.locked)).toEqual([
      "Hello ",
      "{name}",
      ", welcome",
    ]);
  });
});
