import { describe, expect, it } from "vitest";
import { componentFor, fileFor } from "./create-component";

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
