import { expect, test } from "vitest";
import { reservedKey } from "./keys";

const none = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
const press = (key: string, code = "", held: Partial<typeof none> = {}) =>
  reservedKey({ ...none, key, code, ctrlKey: true, ...held });

test("knows the shortcuts of Studio", () => {
  expect(press("e", "KeyE")).toBe("mode");
  expect(press("o", "KeyO", { ctrlKey: false, metaKey: true })).toBe("open");
  expect(press("e", "KeyE", { ctrlKey: false })).toBe(undefined);
});
test("leaves those with another key held to others", () => {
  for (const [key, code] of [
    ["E", "KeyE"],
    ["J", "KeyJ"],
    ["O", "KeyO"],
  ]) {
    expect(press(key, code, { shiftKey: true })).toBe(undefined);
    expect(press(key, code, { altKey: true })).toBe(undefined);
  }
});
test("finds the slash and the backslash also where they need Shift", () => {
  expect(press("/", "Digit7", { shiftKey: true })).toBe("actions");
  expect(press("|", "Backslash", { shiftKey: true })).toBe("bare");
});
