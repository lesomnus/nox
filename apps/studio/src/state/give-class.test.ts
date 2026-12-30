import { describe, expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { classNameFor, movableStyles } from "./give-class";
import { readModel } from "./html";

describe("a class for an element without one", () => {
  it("has the name of the layer, and one that nothing has", () => {
    expect(classNameFor("p", [], true)).toBe("text");
    expect(classNameFor("Card title", [], true)).toBe("cardTitle");
    expect(classNameFor("Card title", ["card-title"], false)).toBe(
      "card-title-2",
    );
    expect(classNameFor("cardTitle", ["cardTitle"], true)).toBe("cardTitle2");
    expect(classNameFor("3 가격", [], false)).toBe("box");
  });
  it("takes the styles over that a rule can say", () => {
    const source = `export default () => <p style={{ paddingLeft: 4, padding: 8, gap, transition: "none", color: "red" }}>x</p>;`;
    const model = readModel(inspect(source, "a.tsx").wire, source);
    expect(
      movableStyles(model.layers[0]).map(({ name, css }) => [name, css]),
    ).toEqual([
      ["padding", 8],
      ["padding-left", 4],
      ["color", "red"],
    ]);
  });
});
