import { describe, expect, it } from "vitest";
import type { Property } from "../../../../tooling/catalog";
import { inspect } from "../source/tsx";
import { fromSource, readModel, toSource } from "./html";
import {
  borderOf,
  cornersOf,
  joinShadow,
  shadowOf,
  typedBorder,
  withPartValue,
  wordsOf,
} from "./shorthand";

const field = (name: string, value?: string | number, tokens?: string) =>
  ({ name, value, tokens }) as Property;

describe("values that CSS writes as one", () => {
  it("are read word by word", () => {
    expect(wordsOf(" 1px solid rgb(1 2 3 / 0.5)")).toEqual([
      ...["1px", "solid", "rgb(1 2 3 / 0.5)"],
    ]);
    expect(cornersOf("8px 4px")).toEqual([8, 4, 8, 4]);
    expect(cornersOf("var(--ui-section-radius) 0 5%")).toEqual([
      ...["lg", 0, "5%", 0],
    ]);
    expect(cornersOf("4px / 8px")).toBeUndefined();
    expect(borderOf("line")).toEqual({
      ...{ width: 1, style: "solid", color: "line" },
    });
    expect(borderOf("dashed var(--ui-brand-color) 2px")).toEqual({
      ...{ width: 2, style: "dashed", color: "brand" },
    });
    expect(shadowOf("inset 0 2px 4px #0003")).toEqual({
      ...{ x: 0, y: 2, blur: 4, spread: 0, color: "#0003", inset: true },
    });
    expect(shadowOf("0 1px 2px #000, 0 0 1px #000")).toBeUndefined();
  });

  it.each([
    [field("radius", 8), "TopLeft", 0, "0 8px 8px"],
    [field("radius", "lg"), "BottomLeft", 4, corner("4px")],
    [field("radius", "0 8px 8px"), "TopLeft", 8, 8],
    [field("radius"), "TopLeft", "md", "var(--ui-pin-input-radius) 0 0"],
    [field("radius", "8px 8px 0 0"), "TopRight", undefined, "8px 0 0"],
    [field("border", "line", "color"), "width", 2, line("2px solid")],
    [field("border", line("2px solid"), "color"), "width", 1, "line"],
    [
      field("border", "2px dashed red", "color"),
      "color",
      "line",
      line("2px dashed"),
    ],
    [field("border", "line"), "color", "#123456", "1px solid #123456"],
    [field("boxShadow", "0 1px 2px #000"), "spread", 3, "0 1px 2px 3px #000"],
    [
      field("boxShadow", "0 1px 2px #000"),
      "color",
      "brand",
      "0 1px 2px var(--ui-brand-color)",
    ],
  ])("%o with another %s", (base, part, value, whole) => {
    expect(withPartValue(base, part, value)).toBe(whole);
  });

  it("keep what a style sheet says about the other corners", () => {
    const paint = { radius: ["6px", "6px", "6px", "6px"] } as never;
    expect(withPartValue(field("radius"), "TopLeft", 0, paint)).toBe(
      "0 6px 6px",
    );
  });

  it("leave out what is nothing", () => {
    expect(joinShadow(shadowOf("0px 0px 0px 0px red")!)).toBe("0 0 red");
  });
});
function corner(last: string) {
  const lg = "var(--ui-section-radius)";
  return `${lg} ${lg} ${lg} ${last}`;
}
function line(start: string) {
  return `${start} var(--ui-shade-48)`;
}

describe("tokens of the theme in a style", () => {
  const read = (tag: string, after = "<Box />") => {
    const source = `import { Box } from "@lesomnus/nox";\nexport default () => <main>${tag}${after}</main>;\n`;
    return readModel(inspect(source, "a.tsx").wire, source).layers[1];
  };
  it("are not for the elements of a page without Nox", () => {
    const layer = read("<p>A</p>", "");
    expect(layer.fields.find((f) => f.name === "color")?.tokens).toBe(
      undefined,
    );
    expect(toSource(layer, "color", "brand")).toBe("brand");
  });
  it("have their names in the fields and are variables in the file", () => {
    const layer = read('<p style={{ color: "var(--ui-muted)" }}>A</p>');
    const color = layer.fields.find((f) => f.name === "color");
    expect(color).toMatchObject({ value: "muted", tokens: "color" });
    expect(toSource(layer, "color", "brand")).toBe("var(--ui-brand-color)");
    expect(toSource(layer, "border", "line")).toBe(line("1px solid"));
    expect(toSource(layer, "borderRadius", "lg")).toBe(
      "var(--ui-section-radius)",
    );
    expect(toSource(layer, "content", "muted")).toBe("muted");
    expect(fromSource(layer, "color", "red")).toBe("red");
  });
  it("stay names in the properties of a primitive", () => {
    const layer = read('<Box background="surface" style={{ zIndex: 2 }} />');
    expect(toSource(layer, "background", "raised")).toBe("raised");
    const names = layer.fields.map((f) => f.name);
    expect(names).toEqual(
      expect.arrayContaining(["style/zIndex", "style/boxShadow", "className"]),
    );
    expect(names).not.toContain("style/padding");
  });
});

describe("a color that is typed for a border", () => {
  it("leaves the width and the style alone", () => {
    expect(typedBorder("#00f", "2px dashed red", false)).toBe(
      "2px dashed #00f",
    );
    expect(typedBorder("#00f", undefined, false)).toBe("1px solid #00f");
    expect(typedBorder("rgb(0 0 0 / 50%)", "3px solid", false)).toBe(
      "3px solid rgb(0 0 0 / 50%)",
    );
  });
  it("is not what is typed otherwise", () => {
    for (const text of ["none", "2px", "1px solid red", "inherit"])
      expect(typedBorder(text, "2px dashed red", false)).toBe(text);
  });
});
