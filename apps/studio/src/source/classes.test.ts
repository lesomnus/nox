import { describe, expect, it } from "vitest";
import { changeClasses, classChanges, splitClassList } from "./classes";

describe("the difference of two class lists", () => {
  const way = (before: string, after: string) =>
    classChanges(splitClassList(before), splitClassList(after));
  it("is about the classes that come and go", () => {
    expect(way("a b c", "a b c")).toEqual([]);
    expect(way("a b", "a b c d")).toEqual([{ add: ["c", "d"] }]);
    expect(way("a b c", "a c")).toEqual([{ remove: ["b"] }]);
    expect(way("a b c", "a x c")).toEqual([{ add: ["x"], remove: ["b"] }]);
    // One in front of another takes its place together with it.
    expect(way("a b", "a x b")).toEqual([{ add: ["x", "b"], remove: ["b"] }]);
    expect(way("", "a")).toEqual([{ add: ["a"] }]);
    expect(way("a", "")).toEqual([{ remove: ["a"] }]);
  });
  it("leads to the other list, or says that it cannot", () => {
    const names = ["", "a", "b", "c", "d"];
    let count = 0;
    for (let seed = 0; seed < 4000; seed++) {
      const pick = (n: number) => names[Math.floor(seed / 5 ** n) % 5];
      const before = splitClassList([0, 1, 2].map(pick).join(" "));
      const after = splitClassList([3, 4, 5].map(pick).join(" "));
      const changes = classChanges(before, after);
      if (changes) {
        count++;
        expect(changes.reduce<string[]>(changeClasses, before)).toEqual(after);
      } else {
        const twice = (list: string[]) => new Set(list).size < list.length;
        expect(twice(before) || twice(after)).toBe(true);
      }
    }
    expect(count).toBeGreaterThan(2000);
  });
  it("leaves what somebody else added since", () => {
    const changes = way("a b c", "a x c d")!;
    expect(
      changes.reduce<string[]>(changeClasses, ["a", "b", "new", "c"]),
    ).toEqual(["a", "x", "new", "c", "d"]);
  });
});
