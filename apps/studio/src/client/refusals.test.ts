import { describe, expect, it } from "vitest";
import type { AnyCommand } from "./protocol";
import { isAlike, Refusals } from "./refusals";

const set = (name: string, path?: string[], id = "a"): AnyCommand => ({
  ...{ type: "set", id, name, value: 1 },
  ...(path && { path }),
});
const classes = (add: string[], remove: string[] = []): AnyCommand => ({
  ...{ type: "class", id: "a" },
  ...{ add, remove },
});
/** Classes with the same beginning say the same style. */
const clash = (one: readonly string[], other: readonly string[]) =>
  one.some((a) => other.some((b) => a.split("-")[0] === b.split("-")[0]));

describe("the same property", () => {
  const alike = (a: AnyCommand, b: AnyCommand) => isAlike(a, b, clash);
  it("has the same name and place", () => {
    expect(alike(set("gap"), set("gap"))).toBe(true);
    expect(alike(set("gap"), { type: "unset", id: "a", name: "gap" })).toBe(
      true,
    );
    expect(alike(set("gap"), set("padding"))).toBe(false);
    expect(alike(set("style", ["color"]), set("style", ["opacity"]))).toBe(
      false,
    );
    expect(alike(set("style", ["color"]), set("style"))).toBe(true);
  });
  it("is a class that says the same", () => {
    expect(alike(classes(["p-4"]), classes(["p-6"], ["p-2"]))).toBe(true);
    expect(alike(classes(["p-4"]), classes(["shadow"]))).toBe(false);
    expect(alike(classes(["p-4"]), set("className"))).toBe(true);
    expect(alike(classes(["p-4"]), set("gap"))).toBe(false);
  });
});

describe("refusals", () => {
  const problem = { code: "revision_conflict", message: "Changed." };
  const add = (all: Refusals, said: string, ...commands: AnyCommand[]) =>
    all.add({
      ...{ problem, outside: true, base: "r", commands, said },
      dragged: false,
    });
  const way = (_: string, id: string) => id;
  it("stay until each property was set again", () => {
    const all = new Refusals();
    add(all, "both", set("gap"), set("padding"));
    all.again([set("color")], clash, way);
    all.again([set("gap", undefined, "b")], clash, way);
    all.again([set("gap")], clash, way);
    expect(all.said).toEqual(["both"]);
    all.again([set("padding")], clash, way);
    expect(all.said).toEqual([]);
  });
  it("go with whoever tells about them, and leave the earlier ones", () => {
    const all = new Refusals();
    add(all, "one", set("gap"));
    const { mark } = all;
    add(all, "two", set("color"));
    expect(all.since(mark).map((r) => r.said)).toEqual(["two"]);
    expect(all.said).toEqual(["one"]);
    expect(all.since(all.mark)).toEqual([]);
  });
});
