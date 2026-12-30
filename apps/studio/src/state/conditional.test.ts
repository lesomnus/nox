import { describe, expect, it } from "vitest";
import type { Condition, Conditional } from "../frame/protocol";
import { inspect } from "../source/tsx";
import {
  classIn,
  notesFor,
  noteText,
  otherwise,
  readConditional,
} from "./conditional";
import { readModel } from "./html";

const layerOf = (tag: string) => {
  const source = `import { Stack, Text } from "@lesomnus/nox";\nexport default function Screen() {\n  return ${tag};\n}\n`;
  return readModel(inspect(source).wire, source).layers[0];
};
const from = (width: number): Condition => ({ is: "width", than: ">=", width });
const hover: Condition = { is: "state", name: "hover" };
const padding = (value: string) => ({
  paddingTop: value,
  paddingRight: value,
  paddingBottom: value,
  paddingLeft: value,
});
const rule = (more: Partial<Conditional> = {}): Conditional => ({
  ...{ by: "md:p-8", isClass: true, when: [from(768)] },
  styles: padding("32px"),
  ...more,
});
const texts = (rules: Conditional[], name: string, tag = "<div />") =>
  notesFor(rules, layerOf(tag), [name]).map(noteText);

describe("the line of a field", () => {
  it("says what applies elsewhere, only now, or not at all any more", () => {
    expect(texts([rule()], "padding")).toEqual([
      "Also 32px from 768px up, by md:p-8",
    ]);
    expect(texts([rule({ applies: true })], "padding")).toEqual([
      "32px only from 768px up, by md:p-8",
    ]);
    const beaten = Object.keys(padding(""));
    expect(texts([rule({ beaten, applies: true })], "padding")).toEqual([
      "Overrides 32px from 768px up, by md:p-8",
    ]);
    expect(texts([rule()], "gap")).toEqual([]);
  });
  it("knows the properties of Nox and leaves attributes alone", () => {
    const wide = rule({ styles: { paddingLeft: "8px", paddingRight: "8px" } });
    expect(texts([wide], "paddingX", "<Stack />")).toEqual([
      "Also 8px from 768px up, by md:p-8",
    ]);
    expect(texts([wide], "padding", "<Stack />")).toEqual([
      "Also 8px right and left from 768px up, by md:p-8",
    ]);
    const size = rule({ styles: { fontSize: "20px", width: "50%" } });
    expect(texts([size], "size", "<Text>A</Text>")).toHaveLength(1);
    expect(texts([size], "width", "<img />")).toEqual([]);
  });
  it("says that there is a query, and not what its code is", () => {
    const query = { is: "query", text: "(orientation: landscape)" } as const;
    const when = (condition: Condition) => [rule({ when: [condition] })];
    expect(texts(when(query), "padding")).toEqual([
      "Also 32px where a media query applies, by md:p-8",
    ]);
    expect(texts(when({ ...query, of: "container" }), "padding")).toEqual([
      "Also 32px where a container query applies, by md:p-8",
    ]);
  });
  it("tells only the last of the rules with the same condition", () => {
    const later = rule({ by: "md:p-4", styles: padding("16px") });
    const other = rule({ by: "hover:p-1", when: [hover] });
    expect(texts([rule(), later, other], "padding")).toEqual([
      "Also 16px from 768px up, by md:p-4",
      "Also 32px on hover, by hover:p-1",
    ]);
  });
});

it("names everywhere else", () => {
  expect(otherwise([[from(1024)], [from(768)]])).toBe("Only below 768px");
  expect(otherwise([[{ is: "width", than: "<=", width: 767 }]])).toBe(
    "Only above 767px",
  );
  expect(otherwise([[hover]])).toBe("Except on hover");
  expect(otherwise([[hover], [from(768)]])).toBe(
    "Except under these conditions",
  );
});

it("finds the class that a CSS Module gave another name", () => {
  const sheet = "/app/src/card.module.css";
  const classes = [
    { path: "src/card.module.css", name: "card" },
    { path: "src/card.module.css", name: "cardWide" },
  ];
  expect(classIn(rule({ by: "_cardWide_x1_3", sheet }), classes)?.name).toBe(
    "cardWide",
  );
  expect(classIn(rule({ by: "_card_x1_3", sheet }), classes)?.name).toBe(
    "card",
  );
  expect(classIn(rule({ by: "_card_x1_3" }), classes)).toBeUndefined();
});

it("drops what the screen made up", () => {
  const good = rule();
  expect(
    readConditional([
      good,
      { by: 1 },
      { ...good, when: [{ is: "width", than: "toString", width: 1 }] },
      { ...good, styles: { padding: {} } },
      null,
    ]),
  ).toEqual([good]);
  expect(readConditional("no")).toEqual([]);
});
