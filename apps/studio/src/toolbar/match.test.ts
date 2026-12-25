import { describe, expect, it } from "vitest";
import { matching } from "./match";

const files = [
  "src/pages/home.tsx",
  "src/pages/homework.tsx",
  "src/home/index.tsx",
  "src/controls/date-picker.tsx",
  "src/controls/Button.tsx",
].map((path) => ({ path }));
const found = (query: string) => matching(query, files).map((f) => f.path);

describe("matching files", () => {
  it("prefers the name, then the start of a name, then the path", () => {
    expect(found("home")).toEqual([
      "src/pages/home.tsx",
      "src/pages/homework.tsx",
      "src/home/index.tsx",
    ]);
  });
  it("finds scattered letters, any case and several words", () => {
    expect(found("dtpck")).toEqual(["src/controls/date-picker.tsx"]);
    expect(found("button")).toEqual(["src/controls/Button.tsx"]);
    expect(found("index src")).toEqual(["src/home/index.tsx"]);
    expect(found("src/pages/home.tsx")).toEqual(["src/pages/home.tsx"]);
  });
  it("has everything by path without a query, and nothing for nonsense", () => {
    expect(found(" ")).toHaveLength(5);
    expect(found(" ")[0]).toBe("src/controls/Button.tsx");
    expect(found("zzz")).toEqual([]);
  });
});
