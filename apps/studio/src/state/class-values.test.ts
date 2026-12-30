import { describe, expect, it } from "vitest";
import type { Deciding } from "../frame/protocol";
import { inspectSheet } from "../source/sheet";
import { inspect } from "../source/tsx";
import {
  changesFor,
  declaredAt,
  isHelper,
  isHome,
  ruleBehind,
  selectorIn,
  strongerThan,
  winnerIn,
  type ClassValues,
} from "./class-values";
import { readModel } from "./html";
import type { SheetFile } from "./sheets";

const path = "src/card.module.css";
const fileOf = (source: string, own = path) => {
  const { wire } = inspectSheet(source, own, "1");
  return {
    ...{ document: "d", path: own, revision: "1", source },
    ...{ rules: wire.layers, broken: false },
  } as SheetFile;
};
const css = `.card { gap: 8px; padding: 4px 8px }
main > .card { color: red }
@media (max-width:640px) { .card { gap: 4px } }
@media (max-width: 640px) { .card { row-gap: 2px } }`;
const classes = [{ path, name: "card" }];
const one = (over: Partial<Deciding>): Deciding => ({
  ...{ selector: "._card_1abcd_1", media: [], nth: 1, styles: [] },
  sheet: `/app/${path}`,
  strong: true,
  ...over,
});
const file = fileOf(css);
const from = { classes, files: [file], width: 960 };

describe("the rule that the frame means", () => {
  it("has the names of the file", () => {
    expect(selectorIn(one({}), classes)).toBe(".card");
    expect(
      selectorIn(one({ selector: "._title_1abcd_4 ._card_1abcd_1" }), classes),
    ).toBe(".title .card");
    const plain = one({ selector: ".a_card_b", sheet: "/app/src/a.css" });
    expect(selectorIn(plain, classes)).toBe(".a_card_b");
  });
  it("is found by its selector and its query", () => {
    const line = (over: Partial<Deciding>) =>
      ruleBehind(one(over), classes, [file])?.rule.line;
    expect(line({})).toBe(1);
    expect(line({ selector: "main > ._card_1abcd_1" })).toBe(2);
    const media = ["(max-width: 640px)"];
    expect(line({ media })).toBe(3);
    expect(line({ media, nth: 2 })).toBe(4);
    expect(line({ media: ["print"] })).toBeUndefined();
  });
  it("is the one with the words of the page, of two for the same widths", () => {
    const twice = fileOf(`@media (max-width: 640px) { .card { gap: 8px } }
@media (width <= 640px) { .card { gap: 11px } }`);
    const line = (media: string) =>
      ruleBehind(one({ media: [media] }), classes, [twice])?.rule.line;
    expect(line("(max-width: 640px)")).toBe(1);
    expect(line("(width <= 640px)")).toBe(2);
  });
});

describe("what the class of an element says", () => {
  it("is the declaration that counts", () => {
    const narrow = { ...from, width: 480 };
    expect(declaredAt("gap", from)).toMatchObject({ raw: "8px" });
    expect(declaredAt("gap", narrow)).toMatchObject({
      ...{ raw: "4px", query: "@media (max-width:640px)" },
    });
    expect(declaredAt("width", from)).toBeUndefined();
    const deciding = [
      one({ styles: ["paddingTop", "paddingLeft"] }),
      one({ selector: "main > ._card_1abcd_1", styles: ["color"] }),
    ];
    expect(declaredAt("padding", { ...from, deciding })?.raw).toBe("4px 8px");
    expect(declaredAt("gap", { ...from, deciding })).toBeUndefined();
    expect(strongerThan("color", { ...from, deciding })).toBe(deciding[1]);
    expect(strongerThan("padding", { ...from, deciding })).toBeUndefined();
  });
  it("loses only to a rule that says all of it", () => {
    const [rule] = file.rules;
    const own = { file, rule };
    const winner = (deciding: Deciding[], name: string) =>
      winnerIn({ ...from, deciding }, own, name);
    const mine = one({ styles: ["rowGap"] });
    const other = one({ styles: ["columnGap"], selector: ".x" });
    expect(winner([mine, other], "gap")).toBe("this");
    const both = one({ styles: ["rowGap", "columnGap"], selector: ".x" });
    expect(winner([both], "gap")).toMatchObject({ selector: ".x" });
    expect(winner([other], "gap")).toBeUndefined();
  });
});

describe("a class that new values can go to", () => {
  const home = (source: string, name = "card") => isHome(fileOf(source), name);
  it("has a rule of its own that can be edited", () => {
    expect(home(".card { gap: 8px }")).toBe(true);
    expect(home(".card {}")).toBe(true);
    expect(home("@media (max-width: 640px) { .card { gap: 8px } }")).toBe(true);
    const more = "@container (min-width: 300px) { .card { gap: 3px } }";
    expect(home(`.card { gap: 8px }\n${more}`)).toBe(true);
  });
  it("is not one that is only in a layer, in a state or next to others", () => {
    expect(home("@layer components { .card { gap: 8px } }")).toBe(false);
    const both = "@layer a { .card { gap: 8px } }\n@media print";
    expect(home(`${both} { .card { gap: 4px } }`)).toBe(false);
    expect(home("main .card { gap: 8px }")).toBe(false);
    expect(home(".card:hover { gap: 8px }")).toBe(false);
  });
  it("is not one of a framework, which no file has", () => {
    const source = '@import "tailwindcss";\n.other { gap: 8px }';
    expect(home(source, "p-4")).toBe(false);
  });
  it("is not a helper by itself", () => {
    const helper = (name: string, says: string) =>
      isHelper(fileOf(`.${name} { ${says} }`), name);
    expect(helper("p-4", "padding: 16px")).toBe(true);
    expect(helper("flex", "display: flex")).toBe(true);
    expect(helper("text-muted", "color: gray")).toBe(true);
    expect(helper("card", "padding: 16px")).toBe(false);
    expect(helper("text-block", "max-width: 60ch")).toBe(false);
    expect(helper("p-4", "padding: 16px; color: red")).toBe(false);
  });
});

describe("where a new value goes", () => {
  const values = (opening: string, over: Partial<ClassValues> = {}) => {
    const source = `import styles from "./card.module.css";\nexport default () => <div ${opening} />;`;
    const saved = readModel(inspect(source, "src/a.tsx").wire, source)
      .layers[0];
    const home = { file, className: "card" };
    return { ...from, saved, layer: saved, homes: [home], home, ...over };
  };
  const card = "className={styles.card}";
  it("is the rule for every width", () => {
    expect(changesFor(values(card), { width: 300 })).toMatchObject([
      { className: "card", query: undefined, css: { width: 300 } },
    ]);
  });
  it("is the element if that says it, or if it was chosen", () => {
    const own = values(`${card} style={{ padding: 8 }}`);
    expect(changesFor(own, { padding: 9 })).toBeUndefined();
    expect(changesFor(own, { paddingLeft: 9 })).toBeUndefined();
    expect(changesFor(own, { gap: 9 })).toBeDefined();
    const alone = values(card, { home: undefined });
    expect(changesFor(alone, { gap: 9 })).toBeUndefined();
  });
  it("is the element if a rule that nobody can edit would win", () => {
    const deciding = [
      one({ selector: "main > ._card_1abcd_1", styles: ["color"] }),
    ];
    const now = values(card, { deciding });
    expect(changesFor(now, { color: "blue" })).toBeUndefined();
    expect(changesFor(now, { width: 1 })).toBeDefined();
  });
});
