import { beforeEach, describe, expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { noApp } from "../../vite/app";
import { setApp } from "./app";
import { isUtility, readModel, utilitiesFor } from "./html";
import {
  isVariant,
  readUtilities,
  splitClasses,
  stylesOf,
  variantChange,
  writeUtilities,
  type TailwindTheme,
} from "./tailwind";

const theme: TailwindTheme = {
  step: 4,
  spacing: { gutter: 18 },
  sizes: { md: 448 },
  colors: { "red-500": "#ef4444", white: "#fff", current: "currentColor" },
  text: { sm: 14, base: 16, lg: 18 },
  weights: { normal: 400, bold: 700 },
  radius: { DEFAULT: 4, md: 6 },
  shadows: { md: "0 4px 6px #0002" },
  leading: { tight: 1.25 },
  tracking: { tight: "-0.025em" },
};
const looks = {
  ...{ boxShadow: "md", lineHeight: "24px", letterSpacing: "-0.025em" },
};
const read = (classes: string, of = theme) =>
  Object.fromEntries(
    [...readUtilities(splitClasses(classes), of)].map(([prop, { value }]) => [
      prop,
      value,
    ]),
  );
const write = (
  classes: string,
  values: Parameters<typeof writeUtilities>[1],
  of = theme,
) => writeUtilities(splitClasses(classes), values, of).join(" ");

describe("utilities of Tailwind", () => {
  it.each([
    ["p-4", { padding: 16 }],
    ["p-[13px]", { padding: 13 }],
    ["p-gutter", { padding: 18 }],
    ["p-0.5", { padding: 2 }],
    ["pl-2 px-4 p-1", { padding: 4, paddingLeft: 8, paddingRight: 16 }],
    [
      "-mt-2 mx-auto",
      { marginTop: -8, marginLeft: "auto", marginRight: "auto" },
    ],
    ["w-full h-1/2 max-w-md", { width: "100%", height: "50%", maxWidth: 448 }],
    ["w-[calc(100%_-_8px)]", { width: "calc(100% - 8px)" }],
    ["size-6 w-8", { width: 32, height: 24 }],
    [
      "text-red-500 text-lg text-center",
      {
        ...{ color: "red-500", fontSize: 18, textAlign: "center" },
      },
    ],
    ["text-[13px] bg-[#abc]", { fontSize: 13, backgroundColor: "#abc" }],
    ["text-[#123456]", { color: "#123456" }],
    ["gap-4 gap-x-2 gap-y-[5px]", { gap: 16, columnGap: 8, rowGap: 5 }],
    ["font-bold rounded", { fontWeight: 700, borderRadius: 4 }],
    ["rounded-md opacity-50", { borderRadius: 6, opacity: 0.5 }],
    [
      "flex flex-col items-center justify-between gap-3",
      {
        ...{ display: "flex", flexDirection: "column", alignItems: "center" },
        ...{ justifyContent: "space-between", gap: 12 },
      },
    ],
    // Unknown, or for some cases only.
    ["md:p-4 hover:bg-white !p-2 p-2! card text-huge -p-4", {}],
    ["p-[var(--x)] hover:bg-white/50 shadow-red-500", {}],
    [
      "rounded-md rounded-t rounded-tl-none",
      {
        ...{ borderRadius: 6, borderTopLeftRadius: 0 },
        borderTopRightRadius: 4,
      },
    ],
    [
      "border border-dashed border-red-500 bg-white/50",
      {
        ...{ borderWidth: 1, borderStyle: "dashed", borderColor: "red-500" },
        backgroundColor: "white/50",
      },
    ],
    ["border-2 border-[#123]", { borderWidth: 2, borderColor: "#123" }],
    ["shadow-md leading-6 tracking-tight", looks],
    ["leading-tight leading-[1.3]", { lineHeight: 1.3 }],
  ])("reads %s", (classes, styles) => {
    expect(read(classes)).toEqual(styles);
  });

  it.each([
    ["p-4", { padding: 24 }, "p-6"],
    ["a p-4 b", { padding: 13 }, "a p-[13px] b"],
    ["a", { gap: 16 }, "a gap-4"],
    ["gap-4 gap-x-2", { columnGap: 12 }, "gap-4 gap-x-3"],
    ["gap-x-2", { rowGap: 13 }, "gap-x-2 gap-y-[13px]"],
    ["gap-4 gap-x-2", { columnGap: undefined }, "gap-4"],
    ["gap-4 gap-x-2", { gap: 20 }, "gap-5 gap-x-2"],
    ["p-4", { padding: 18 }, "p-gutter"],
    ["p-4", { paddingLeft: 8 }, "p-4 pl-2"],
    ["px-4", { paddingLeft: 8 }, "px-4 pl-2"],
    ["px-4 pl-2", { paddingLeft: undefined }, "pr-4"],
    ["p-4 a", { padding: undefined }, "a"],
    ["m-1", { margin: -8 }, "-m-2"],
    ["p-1 md:p-8", { padding: 8 }, "p-2 md:p-8"],
    ["p-1 p-2", { padding: 12 }, "p-3"],
    ["", { padding: 54 }, "p-[54px]"],
    ["", { padding: 6 }, "p-1.5"],
    ["", { padding: 18.5 }, "p-[18.5px]"],
    ["w-4", { width: "100%" }, "w-full"],
    ["w-4", { width: "calc(100% - 8px)" }, "w-[calc(100%_-_8px)]"],
    ["", { maxWidth: 448 }, "max-w-112"],
    ["size-6", { width: 32 }, "size-6 w-8"],
    ["size-6", { width: undefined }, "h-6"],
    ["text-sm text-red-500", { color: "white" }, "text-sm text-white"],
    ["text-sm text-red-500", { color: "#ef4444" }, "text-sm text-red-500"],
    ["text-sm", { fontSize: 18, color: "#123" }, "text-lg text-[#123]"],
    ["", { fontWeight: "bold" }, "font-bold"],
    ["", { fontWeight: 550 }, "font-[550]"],
    ["rounded-md", { borderRadius: 4 }, "rounded"],
    ["rounded-md", { borderRadius: 5 }, "rounded-[5px]"],
    ["flex", { display: "none" }, "hidden"],
    ["", { justifyContent: "flex-end" }, "justify-end"],
    ["", { opacity: 0.37 }, "opacity-37"],
    ["a", { borderWidth: 1, borderStyle: "dashed" }, "a border border-dashed"],
    ["border border-red-500", { borderWidth: 3 }, "border-3 border-red-500"],
    ["border-2", { borderColor: "#abc" }, "border-2 border-[#abc]"],
    ["bg-white/50", { backgroundColor: "red-500" }, "bg-red-500"],
    [
      "rounded-t-md",
      { borderTopLeftRadius: 0 },
      "rounded-t-md rounded-tl-none",
    ],
    ["rounded", { borderBottomLeftRadius: 5 }, "rounded rounded-bl-[5px]"],
    ["", { boxShadow: "md" }, "shadow-md"],
    ["shadow-md", { boxShadow: "0 1px 2px #000" }, "shadow-[0_1px_2px_#000]"],
    ["", { lineHeight: "24px" }, "leading-6"],
    ["leading-6", { lineHeight: 1.25 }, "leading-tight"],
    ["leading-6", { lineHeight: 1.4 }, "leading-[1.4]"],
    ["", { letterSpacing: 0.5 }, "tracking-[0.5px]"],
  ])("changes %s with %o", (classes, values, next) => {
    expect(write(classes, values)).toBe(next);
  });

  it("knows a prefix, which is no variant", () => {
    const colon = { ...theme, prefix: "tw:" };
    expect(read("tw:p-4 tw:md:p-8 p-1", colon)).toEqual({ padding: 16 });
    expect(write("tw:p-4", { padding: 24, marginTop: -4 }, colon)).toBe(
      "tw:p-6 tw:-mt-1",
    );
    expect(isVariant("tw:p-4", "tw:")).toBe(false);
    expect(isVariant("tw:md:p-4", "tw:")).toBe(true);
    expect(isVariant("bg-[url(a:b)]")).toBe(false);
  });

  it("tells what a new class shows before its CSS is there", () => {
    const isNew = (name: string) => name !== "gap-2";
    expect(
      stylesOf(splitClasses("p-6 gap-2 text-red-500"), theme, isNew),
    ).toEqual([
      { name: "color", value: "#ef4444", utility: "text-red-500" },
      { name: "padding", value: 24, utility: "p-6" },
    ]);
  });
});

describe("elements with classes", () => {
  beforeEach(() => {
    setApp({ ...noApp, tailwind: true, utilities: theme });
    return () => setApp(noApp);
  });
  const layer = (tag: string) => {
    const source = `export default () => ${tag};\n`;
    return readModel(inspect(source, "a.tsx").wire, source).layers[0];
  };
  const field = (tag: string, name: string) =>
    layer(tag).fields.find((f) => f.name === name);

  it("show what the classes say in the fields for styles", () => {
    const tag =
      '<div className="p-4 gap-x-2 text-red-500" style={{ width: 80 }} />';
    expect(field(tag, "padding")).toMatchObject({ value: 16, utility: "p-4" });
    expect(field(tag, "color")).toMatchObject({ value: "red-500" });
    expect(field(tag, "gap")?.value).toBeUndefined();
    expect(field(tag, "columnGap")).toMatchObject({
      ...{ value: 8, utility: "gap-x-2" },
    });
    expect(field(tag, "width")?.utility).toBeUndefined();
    expect(field(tag, "width")?.value).toBe(80);
  });

  it("get classes for all that `style` does not say already", () => {
    const mixed = layer('<div className="p-4" style={{ width: 80 }} />');
    expect(isUtility(mixed, "padding")).toBe(true);
    expect(isUtility(mixed, "height")).toBe(true);
    expect(isUtility(mixed, "width")).toBe(false);
    expect(isUtility(mixed, "className")).toBe(false);
    expect(utilitiesFor(mixed, { height: 40 })).toEqual([{ add: ["h-10"] }]);
    expect(utilitiesFor(mixed, { padding: 24 })).toEqual([
      { add: ["p-6"], remove: ["p-4"] },
    ]);
    expect(isUtility(layer("<div />"), "padding")).toBe(true);
    expect(isUtility(layer("<div style={{ width: 80 }} />"), "height")).toBe(
      false,
    );
    expect(isUtility(layer("<div className={x} />"), "padding")).toBe(false);
    const image = layer('<img className="w-4" />');
    expect(isUtility(image, "width")).toBe(false);
    expect(isUtility(image, "style/width")).toBe(true);
    expect(utilitiesFor(image, { "style/width": undefined })).toEqual([
      { remove: ["w-4"] },
    ]);
  });
});

describe("a class for some widths", () => {
  const change = (name: string, prop: string, value: number, of = theme) =>
    variantChange(name, prop, value, of)?.add?.join();
  it("gets another value under the same condition", () => {
    expect(variantChange("md:p-8", "padding", 40, theme)).toEqual({
      remove: ["md:p-8"],
      add: ["md:p-10"],
    });
    expect(change("dark:md:gap-2", "gap", 7)).toBe("dark:md:gap-[7px]");
    expect(change("min-[700px]:p-[3px]", "padding", 40)).toBe(
      "min-[700px]:p-10",
    );
    const tw = { ...theme, prefix: "tw:" };
    expect(change("tw:md:p-8", "padding", 40, tw)).toBe("tw:md:p-10");
    expect(change("tw:p-8", "padding", 40, tw)).toBeUndefined();
  });
  it("stays if it says something else, or that as well", () => {
    expect(change("p-8", "padding", 40)).toBeUndefined();
    expect(change("md:px-8", "padding", 40)).toBeUndefined();
    expect(change("md:gap-8", "padding", 40)).toBeUndefined();
    expect(change("md:foo", "padding", 40)).toBeUndefined();
  });
});
