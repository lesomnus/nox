import { describe, expect, it } from "vitest";
import { inOrder, matching } from "./match";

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

describe("the order of files to open", () => {
  const all = [
    { path: "src/orders/order-row.tsx" },
    { path: "src/screens/reorder.tsx", screen: true },
    { path: "src/order.tsx", problem: "It exports no component." },
    { path: "src/screens/orders.tsx", screen: true },
    { path: "src/admin/orders.tsx", screen: true },
  ];
  const paths = (query: string, recent?: string[]) =>
    inOrder(query, all, recent).map((f) => f.path);
  it("has screens first, then their parts, then what cannot be shown", () => {
    expect(paths("order")).toEqual([
      "src/admin/orders.tsx",
      "src/screens/orders.tsx",
      "src/screens/reorder.tsx",
      "src/orders/order-row.tsx",
      "src/order.tsx",
    ]);
  });
  it("prefers the last one opened only among equally good matches", () => {
    const recent = ["src/screens/reorder.tsx", "src/screens/orders.tsx"];
    expect(paths("order", recent).slice(0, 3)).toEqual([
      "src/screens/orders.tsx",
      "src/admin/orders.tsx",
      "src/screens/reorder.tsx",
    ]);
  });
});
