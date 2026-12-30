import { expect, it } from "vitest";
import { meantForText, textClosed, textTaken, wentOn } from "./guard";

const key = (key: string, more: Partial<KeyboardEvent> = {}) =>
  meantForText({ key, ...more } as KeyboardEvent);

it("ignores a key that is still held down after an editor closed", () => {
  textClosed();
  expect(key("Backspace")).toBe(true);
  expect(key("Backspace", { repeat: true })).toBe(true);
});

it("takes Delete for the layer once another key was pressed", () => {
  textClosed();
  expect(key("]", { ctrlKey: true })).toBe(false);
  expect(key("Delete")).toBe(false);
});

it("takes Delete for the layer once somebody went on somewhere else", () => {
  textClosed();
  wentOn();
  expect(key("Delete")).toBe(false);
  // Whoever still types does not know yet that the editor is gone.
  textTaken();
  wentOn();
  expect(key("Delete")).toBe(true);
});
