import { describe, expect, it } from "vitest";
import type { Layer, NodeCommand } from "../../../../tooling/catalog";
import { labelOf } from "../inspector/sections";
import { itemize, summarize } from "./summary";

const layer = (id: string, name: string, more: object = {}) =>
  ({ id, name, depth: 0, fields: [], ...more }) as unknown as Layer;
const layers = [
  layer("p", "p", { html: true }),
  layer("plan", "Plan", { project: "/plan#Plan" }),
  layer("icon", "Icon"),
  layer("button", "Button"),
];
const titles: Record<string, string> = { "nox.preset.row": "Row" };
const said = (...commands: NodeCommand[]) =>
  summarize(commands, layers, (name) => titles[name] ?? name);

describe("what the history says", () => {
  it("has words instead of ids and paths", () => {
    expect(said({ type: "insert", id: "p", name: "nox.preset.row" })).toBe(
      "Insert Row",
    );
    expect(
      said({ type: "set", id: "p", name: "content.0", value: "Hello" }),
    ).toBe("Change text of p");
    expect(said({ type: "unset", id: "p", name: "aria-label" })).toBe(
      "Reset accessible label on p",
    );
    expect(
      said({
        type: "set",
        id: "plan",
        name: "tiers",
        path: [1, "seats"],
        value: 2,
      }),
    ).toBe("Set tiers, seats on Plan");
  });
  it("tells the classes that come and go", () => {
    const change = (add: string[], remove: string[] = [], id = "p") =>
      ({ type: "class", id, add, remove }) as const;
    expect(said(change(["p-4"]))).toBe("Add class p-4 to p");
    expect(said(change([], ["p-4"]))).toBe("Remove class p-4 from p");
    expect(said(change(["p-6"], ["p-4"]))).toBe("Change class p-4 to p-6 on p");
    // `b` only tells where the other one goes.
    expect(said(change(["a", "b"], ["b"]))).toBe("Add class a to p");
    expect(said(change(["p-4"]), change(["m-4"]))).toBe("Change classes of p");
    expect(said(change(["p-4"]), change(["p-4"], [], "plan"))).toBe(
      "Add class p-4 to 2 layers",
    );
    expect(itemize([change(["p-6"], ["p-4"])], layers)).toEqual([
      { what: "p, classes", value: "add p-6, remove p-4" },
    ]);
  });
  it("names several layers and mixed changes", () => {
    const set = (id: string, name: string): NodeCommand => ({
      type: "set",
      id,
      name,
      value: 1,
    });
    expect(said(set("p", "gap"), set("plan", "gap"))).toBe(
      "Set gap on 2 layers",
    );
    expect(said(set("p", "gap"), set("p", "wrap"))).toBe("Change p");
  });
});

describe("the labels of properties", () => {
  const [html, plan, icon, button] = layers;
  it("belong to the component that they were made for", () => {
    expect(labelOf("name", icon)).toBe("Icon");
    for (const other of [html, plan, button])
      expect(labelOf("name", other)).toBe("Name");
    expect(labelOf("tiers/0/name", plan)).toBe("Name");
    expect(labelOf("as", plan)).toBe("As");
    expect(labelOf("href", plan)).toBe("Href");
    expect(labelOf("href", html)).toBe("Link");
    expect(labelOf("src", layer("x", "Icon", { project: "/x#Icon" }))).toBe(
      "Src",
    );
  });
});
