import { describe, expect, it } from "vitest";
import { componentNames } from "../../../../tooling/catalog";
import { items, search } from "./components";

const labels = (query: string) => search(query).map((item) => item.label);

describe("component search", () => {
  it.each([
    ["Input", "Text field"],
    ["textfield", "Text field"],
    ["TextInput", "Text field"],
    ["select", "Value menu"],
    ["modal", "Dialog"],
    ["sheet", "Drawer"],
    ["toggle", "Switch"],
    ["img", "Image"],
    ["navbar", "Page toolbar"],
    ["heading", "Text"],
  ])("finds what people call %s", (query, label) => {
    expect(labels(query)).toContain(label);
  });
  it("puts a name before a mention", () => {
    expect(labels("textbox")[0]).toBe("Text field");
    expect(labels("button")[0]).toBe("Button");
    expect(labels("text")[0]).toMatch(/^Text/);
  });
  it("puts the whole name first, a component before an element of HTML", () => {
    expect(labels("table")[0]).toBe("Table");
    expect(labels("TableRow")[0]).toBe("Table row");
    expect(labels("table row")[0]).toBe("Table row");
    expect(labels("button").slice(0, 2)).toEqual(["Button", "<button>"]);
    expect(labels("input").slice(0, 2)).toEqual(["<input>", "Text field"]);
    expect(labels("div")[0]).toBe("<div>");
    expect(labels("<h2>")[0]).toBe("<h2>");
  });
  it("reaches every component by its name", () => {
    for (const name of componentNames) {
      expect(items().some((item) => item.name === name)).toBe(true);
      expect(search(name).some((item) => item.name === name)).toBe(true);
    }
  });
});
