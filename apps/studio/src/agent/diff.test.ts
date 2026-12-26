import { describe, expect, it } from "vitest";
import { diffLines, hunksOf, pairLines } from "./diff";

const show = (before: string, after: string) =>
  diffLines(before, after)
    .map(
      ({ kind, text }) =>
        ({ same: " ", added: "+", removed: "-" })[kind] + text,
    )
    .join("\n");

describe("diffLines", () => {
  it("finds the changed lines", () => {
    expect(show("a\nb\nc\nd", "a\nx\nc\ny\nd")).toBe(" a\n-b\n+x\n c\n+y\n d");
    expect(show("a", "a")).toBe(" a");
    expect(show("", "a\nb")).toBe("-\n+a\n+b");
  });
  it("numbers the lines of both versions", () => {
    const lines = diffLines("a\nb\nc", "a\nc");
    expect(lines.map((l) => [l.before, l.after])).toEqual([
      [1, 1],
      [2, undefined],
      [3, 2],
    ]);
  });
  it("gives both texts back", () => {
    const pick = () => "abc"[Math.floor(Math.random() * 3)];
    for (let i = 0; i < 200; i++) {
      const [a, b] = [0, 1].map(() =>
        Array.from({ length: Math.floor(Math.random() * 8) }, pick).join("\n"),
      );
      const lines = diffLines(a, b);
      const side = (without: string) =>
        lines
          .filter((l) => l.kind !== without)
          .map((l) => l.text)
          .join("\n");
      expect([side("added"), side("removed")]).toEqual([a, b]);
    }
  });
});

it("leaves out lines far from a change", () => {
  const before = Array.from({ length: 20 }, (_, i) => `line ${i}`);
  const after = before.map((line, i) => (i === 10 ? "changed" : line));
  const hunks = hunksOf(diffLines(before.join("\n"), after.join("\n")));
  expect(hunks).toMatchObject([
    { skipped: 8 },
    { lines: { length: 6 } },
    { skipped: 7 },
  ]);
});

describe("pairLines", () => {
  it("puts a line next to the one it became", () => {
    const pairs = pairLines(diffLines("a\nb\nc", "a\nx\ny\nc"));
    expect(pairs.map((p) => p.map((l) => l?.text))).toEqual([
      ["a", "a"],
      ["b", "x"],
      [undefined, "y"],
      ["c", "c"],
    ]);
  });
});
