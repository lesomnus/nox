import { expect, it } from "vitest";
import { reasonOf, wayTo } from "./circle";

const graph = {
  "/a#A": ["/b#B", "/d#D"],
  "/b#B": ["/c#C"],
  "/d#D": ["/a#A"],
};
const reason = (from: string, to: string) => {
  const way = wayTo(graph, from, to);
  return way && reasonOf(way);
};

it("finds the way from a component to one inside of it", () => {
  expect(reason("/a#A", "/a#A")).toBe("A cannot be inside itself.");
  expect(reason("/b#B", "/c#C")).toBe("B cannot be inside C: B contains C.");
  expect(reason("/a#A", "/c#C")).toBe(
    "A cannot be inside C: A contains B, and B contains C.",
  );
  // The other way round is fine, also next to a circle.
  expect(reason("/c#C", "/a#A")).toBeUndefined();
  expect(reason("/b#B", "/a#A")).toBeUndefined();
});
