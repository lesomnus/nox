import { describe, expect, it } from "vitest";
import { componentNames, synonyms } from "../../../../tooling/catalog";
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
  it.each([
    ["card", "Card"],
    ["badge", "Badge"],
    ["tag", "Badge"],
    ["pill", "Pill"],
    ["alert", "Alert"],
    ["banner", "Alert"],
    ["statistic", "Stat"],
    ["empty state", "Empty state"],
    ["page header", "Page header"],
    ["setting", "Switch field"],
    ["checkbox field", "Checkbox field"],
    ["danger zone", "Danger zone"],
    ["pagination", "Pagination"],
    ["tree", "Tree"],
    ["breadcrumbs", "Breadcrumbs"],
    ["upload", "File field"],
    ["date", "Date field"],
    ["number", "Number field"],
    ["chart", "Bar list"],
    ["price", "Price"],
    ["toggle", "Switch"],
    ["dropdown", "Value menu"],
    ["tabs", "Tabs"],
    ["avatar", "Avatar"],
    ["profile", "Avatar"],
    ["section group", "Section group"],
    ["section columns", "Section columns"],
    ["page transition", "Page transition"],
    ["divider", "Divider"],
    ["heading", "Heading"],
    ["paragraph", "Text"],
    ["image", "Image"],
    ["modal", "Dialog"],
    ["Paragraph ", "Text"],
    ["comment", "Comment"],
    ["comments", "Discussion"],
    ["discussion", "Discussion"],
    ["conversation", "Discussion"],
    ["thread", "Comment thread"],
    ["reply", "Comment thread"],
    ["reaction", "Comment reactions"],
    ["emoji", "Reaction picker"],
    ["editor", "Comment composer"],
    ["composer", "Comment composer"],
    ["mention", "Mention"],
  ])("puts what people mean by %s first", (query, label) => {
    expect(labels(query)[0]).toBe(label);
  });
  it("knows everything that a synonym names", () => {
    const names = items().map((item) => item.name);
    for (const meant of Object.values(synonyms))
      for (const name of meant) expect(names).toContain(name);
  });
  it.each(["<table", "<section>", "<button>", "<a", "<h2>", "</p>"])(
    "puts the element first for %s",
    (query) => {
      expect(labels(query)[0]).toBe(`<${query.replace(/[</>]/g, "")}>`);
    },
  );
  it("lists elements first after a bracket", () => {
    expect(search("<")[0].category).toBe("HTML");
    expect(labels("<tab").slice(0, 2)).toEqual(["<table>", "Tabs"]);
  });
  it("reaches every component by its name", () => {
    for (const name of componentNames) {
      expect(items().some((item) => item.name === name)).toBe(true);
      expect(search(name).some((item) => item.name === name)).toBe(true);
    }
  });
});
