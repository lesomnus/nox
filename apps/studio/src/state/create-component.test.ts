import { describe, expect, it } from "vitest";
import { componentFor, fileFor, placesFor } from "./create-component";

describe("the name of a new component", () => {
  it("is made of any words", () => {
    for (const [words, name] of [
      ["order count", "OrderCount"],
      [" Order  count ", "OrderCount"],
      ["order-count", "OrderCount"],
      ["OrderCount", "OrderCount"],
      ["card 2", "Card2"],
    ])
      expect(componentFor(words)).toEqual({ name });
    expect(componentFor(" ")).toEqual({});
  });
  it("needs a letter in front", () => {
    expect(componentFor("2 cards")).toEqual({
      problem: "Start with a letter.",
    });
    for (const words of ["주문", "!?"])
      expect(componentFor(words).problem).toBe(
        "Use at least one letter from A to Z.",
      );
  });
  it("gives the file one like that of the screen", () => {
    expect(fileFor("OrderCount", "src/screens/home.tsx")).toBe(
      "order-count.tsx",
    );
    expect(fileFor("OrderCount", "src/screens/Home.tsx")).toBe(
      "OrderCount.tsx",
    );
  });
});

describe("the file of a new component", () => {
  const part = (module: string, name = "Part") => ({
    ...{ id: `${module}#${name}`, name, export: name, modules: [module] },
    ...{ from: module, container: false, text: false, fields: [] },
    template: "<{tag} />",
  });
  const home = "src/screens/home.tsx";
  it("is with most of the others, and can be next to the screen", () => {
    const components = [
      part("/src/components/card"),
      part("/src/components/badge"),
      part("/src/screens/parts"),
      part("/src/screens/home", "default"),
      part("/src/screens/about", "default"),
      part("/src/screens/billing", "default"),
      part("ui-kit"),
    ];
    expect(placesFor("OrderCount", home, components)).toEqual({
      file: "src/components/order-count.tsx",
      near: "src/screens/order-count.tsx",
      folder: "src/components/",
    });
  });
  it("is called the way that those are", () => {
    const { file, near } = placesFor("OrderCount", home, [
      part("/src/components/InfoCard"),
    ]);
    expect(file).toBe("src/components/OrderCount.tsx");
    expect(near).toBe("src/screens/order-count.tsx");
  });
  it("is next to the screen without any others", () => {
    for (const components of [[], [part("/src/screens/parts")]])
      expect(placesFor("OrderCount", home, components)).toEqual({
        file: "src/screens/order-count.tsx",
        near: undefined,
        folder: "src/screens/",
      });
  });
});
