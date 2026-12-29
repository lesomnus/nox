import { describe, expect, it } from "vitest";
import { hasCode, isPlain, isSelfContained } from "./snippet";

describe("a handler that needs nothing around it", () => {
  it.each([
    "() => {}",
    "(e) => e.preventDefault()",
    "e => { const key = e.key; if (key) e.stopPropagation(); }",
    '() => ({ name: "x", size: 1 })',
  ])("%s", (code) => expect(isSelfContained(code)).toBe(true));
  it.each([
    "save",
    "() => save()",
    "() => setOpen(true)",
    "(e) => window.alert(e)",
    "(e) => fetch(e.target.value)",
    "() => { ...rest }",
    "(e) => ({ ...rest })",
    "(e = save) => e",
    "(e) => e ? save : e",
    "() => `${name}`",
    "() => this.close()",
    "function () {}",
  ])("not %s", (code) => expect(isSelfContained(code)).toBe(false));
  it("travels, and is still no plain value", () => {
    const tsx = '<Switch label="A" checked={false} onChange={() => {}} />';
    expect(hasCode(tsx)).toBe(false);
    expect(isPlain(tsx)).toBe(false);
    expect(hasCode('<Row icon={<Icon name="add" />} />')).toBe(false);
    expect(hasCode("<Row icon={<Icon name={name} />} />")).toBe(true);
    expect(hasCode("<Text>{() => {}}</Text>")).toBe(true);
    expect(isPlain("<Box padding={4} />")).toBe(true);
    const styled = '<Section style={{ alignContent: "start" }} />';
    expect(hasCode(styled)).toBe(false);
    expect(isPlain(styled)).toBe(false);
  });
});
