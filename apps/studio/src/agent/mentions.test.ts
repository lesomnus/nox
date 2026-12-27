import { expect, it } from "vitest";
import { mentionAt } from "./mentions";

const query = (text: string, chosen?: string[]) =>
  mentionAt(text, text.length, chosen)?.query;

it("finds the words after the last @", () => {
  expect(query("Make @")).toBe("");
  expect(query("Make @reset bill")).toBe("reset bill");
  expect(mentionAt("Like (@Lin here", 10)).toEqual({ query: "Lin", start: 6 });
  expect(query("one @Lin and @des")).toBe("des");
  expect(query("me@example.com")).toBeUndefined();
});

it("ends where a sentence goes on", () => {
  expect(query("@Lin ")).toBeUndefined();
  expect(query("@Lin\nPark")).toBeUndefined();
  expect(query("@one two three four five")).toBeUndefined();
  expect(query("@Lin Park is", ["Lin Park"])).toBeUndefined();
  expect(query("@Lin Park", ["Lin Park"])).toBe("Lin Park");
});
