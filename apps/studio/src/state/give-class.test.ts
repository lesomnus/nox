import { describe, expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { classNameFor, homeFor, movableStyles } from "./give-class";
import { readModel } from "./html";

describe("a class for an element without one", () => {
  it("goes into the style sheet that the screen uses", () => {
    const plain = [
      { path: "src/app.css", classes: [] },
      { path: "src/screens/home.css", classes: [] },
      { path: "src/late.css", classes: [] },
    ];
    const screen = "src/screens/home.tsx";
    expect(
      homeFor(`import css from "./home.module.css";`, screen, plain),
    ).toEqual({ path: "src/screens/home.module.css", module: "css" });
    expect(homeFor("", screen, plain)).toEqual({
      path: "src/screens/home.css",
    });
    expect(homeFor("", "src/other/a.tsx", plain)).toEqual({
      path: "src/late.css",
    });
    expect(homeFor("", screen, [])).toBeUndefined();
  });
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
