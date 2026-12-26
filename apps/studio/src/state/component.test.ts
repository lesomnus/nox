import { describe, expect, it } from "vitest";
import { inspect } from "../source/tsx";
import {
  componentNamed,
  outermost,
  screenOf,
  usesIn,
  viewOf,
} from "./component";
import { readModel } from "./html";

const source = `const note = <i>Note</i>;
function Card() {
  const Head = () => <b>Head</b>;
  return <p><Head /></p>;
}
function Never() { return <u /> }
export function Row() { return <li><Card /></li>; }
export default function Screen() { return <ul><Card /><Row /></ul>; }`;
const model = (file = "screen.tsx", text = source) =>
  readModel(inspect(text, file).wire, text);
const names = (component?: string, shows?: string) =>
  viewOf(model(), { component, shows }).layers.map((l) => l.name);

describe("what of a file is open", () => {
  it("is the screen without the inside of the components it uses", () =>
    // Nothing else leads to a component that nobody uses.
    expect(names()).toEqual(["i", "u", "ul", "Card", "Row"]));
  it("is one component without those in it", () => {
    expect(names("Card")).toEqual(["p", "Head"]);
    expect(names("Head")).toEqual(["b"]);
    expect(names("Row")).toEqual(["li", "Card"]);
  });
  it("follows the setup of the app", () =>
    expect(names(undefined, "Row")).toEqual([
      "i",
      "u",
      "li",
      "Card",
      "ul",
      "Card",
      "Row",
    ]));
  it("counts every use in the file", () => {
    const all = model();
    expect(usesIn(all.layers, componentNamed(all, "Card")!)).toBe(2);
  });
  it("finds what a component is a part of", () => {
    const all = model();
    expect(outermost(all, componentNamed(all, "Head")!)?.name).toBe("Card");
  });
});
it("finds the screen the way the canvas does", () => {
  const text = `export const Beta = () => <b />;
export const Alpha = () => <a />;
export const orderList = 1;`;
  expect(screenOf(model("x.tsx", text))?.name).toBe("Alpha");
  expect(screenOf(model("pages/be-ta.tsx", text))?.name).toBe("Beta");
});
