import { describe, expect, it } from "vitest";
import { ruleChanges, ruleWords, withOldRule } from "./rule-changes";

const css = `.list {
  display: grid; /* a list */
  gap: 16px;
}

.item {
  padding: 4px;
}

@media (width < 600px) {
  .item {
    padding: 2px;
  }
}
`;
const changes = (now: string, before = css) =>
  ruleChanges(before, now, "a.css").map((c) => `${c.kind} ${ruleWords(c)}`);
/** Takes back the change with these words. */
const back = (now: string, words: string, before = css) => {
  const found = ruleChanges(before, now, "a.css").find(
    (c) => ruleWords(c) === words,
  );
  expect(found).toBeDefined();
  return withOldRule(before, now, found!.key);
};

describe("taking back one rule", () => {
  it("restores its text, and leaves the others", () => {
    const now = css
      .replace("16px", "24px")
      .replace("display: grid; /* a list */\n  ", "")
      .replace("padding: 4px", "padding: 8px");
    expect(changes(now)).toEqual([
      "changed .list no display any more, gap 16px → 24px",
      "changed .item padding 4px → 8px",
    ]);
    expect(back(now, ".list no display any more, gap 16px → 24px")).toBe(
      css.replace("4px", "8px"),
    );
    expect(back(now, ".item padding 4px → 8px")).toBe(
      now.replace("8px", "4px"),
    );
  });
  it("tells a rule in a condition from the one outside", () => {
    const now = css.replace("4px", "8px").replace("2px", "3px");
    expect(back(now, ".item at @media (width < 600px) padding 2px → 3px")).toBe(
      css.replace("4px", "8px"),
    );
  });
  it("removes one that was added, with its lines", () => {
    const added = ".new {\n  gap: 1px;\n}\n";
    for (const now of [
      css.replace(".item {", `${added}\n.item {`),
      `${css}\n${added}`,
      added + "\n" + css,
    ]) {
      expect(changes(now)).toEqual(["added .new new gap 1px"]);
      expect(back(now, ".new new gap 1px")?.trim()).toBe(css.trim());
    }
    const inside = css.replace(
      "2px;\n  }\n",
      `2px;\n  }\n  .new {\n    gap: 1px;\n  }\n`,
    );
    expect(back(inside, ".new at @media (width < 600px) new gap 1px")).toBe(
      css,
    );
  });
  it("puts one that was removed back where it was", () => {
    const list = css.slice(0, css.indexOf(".item"));
    const item = ".item {\n  padding: 4px;\n}\n\n";
    expect(changes(css.replace(item, ""))).toEqual(["removed .item is gone"]);
    expect(back(css.replace(item, ""), ".item is gone")).toBe(css);
    expect(back(css.replace(list, ""), ".list is gone")).toBe(css);
    // What is around it can have changed too.
    const wide = (text: string) => text.replace("16px", "24px");
    expect(back(wide(css.replace(item, "")), ".item is gone")).toBe(wide(css));
    const inside = "  .item {\n    padding: 2px;\n  }\n";
    expect(
      back(css.replace(inside, ""), ".item at @media (width < 600px) is gone"),
    ).toBe(css);
    expect(back("", ".item is gone")).toBe(".item {\n  padding: 4px;\n}\n");
  });
  it("keeps what changed in the rules inside", () => {
    const nested = ".a {\n  gap: 1px;\n  .b {\n    gap: 2px;\n  }\n}\n";
    const now = nested.replace("1px", "5px").replace("2px", "6px");
    expect(back(now, ".a gap 1px → 5px", nested)).toBe(
      nested.replace("2px", "6px"),
    );
    expect(back(now, ".a .b gap 2px → 6px", nested)).toBe(
      nested.replace("1px", "5px"),
    );
  });
  it("refuses where the rule around it is gone as well", () => {
    const [outer] = css.split("@media");
    expect(
      back(outer, ".item at @media (width < 600px) is gone"),
    ).toBeUndefined();
  });
});
