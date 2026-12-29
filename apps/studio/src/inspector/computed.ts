import type { Look, Paint } from "../frame/protocol";
import { corners, type Corner } from "../state/shorthand";
import { readableColor } from "./color-field";

/** What a field shows in grey where the file does not say it. */
export type Inherited = Readonly<Record<string, string>>;

const number = (css: string) => {
  const [, digits] = /^(-?[\d.]+)(?:px)?$/.exec(css) ?? [];
  return digits === undefined ? css : String(Number(Number(digits).toFixed(2)));
};
const weights: Record<string, string> = {
  ...{ 400: "regular", 500: "medium", 600: "semibold", 700: "bold" },
};
/** Relative to the size of the text, as designers and the file say it. */
function lines({ lineHeight, fontSize }: Paint) {
  const ratio = parseFloat(lineHeight) / parseFloat(fontSize);
  return Number.isFinite(ratio) ? String(Number(ratio.toFixed(2))) : "Normal";
}

/** How an element looks, by the names that its properties and its styles have. */
export function inheritedOf(paint: Paint): Inherited {
  const { radius, letterSpacing, fontWeight, borderStyle } = paint;
  const line = borderStyle === "none" ? "0" : number(paint.borderWidth);
  const visible = line !== "0";
  const background = /gradient|url/.test(paint.background)
    ? paint.background
    : readableColor(paint.background) && paint.background;
  const border = visible ? readableColor(paint.borderColor) : "";
  const round = radius.every((r) => r === radius[0])
    ? number(radius[0])
    : "Mixed";
  const size = number(paint.fontSize);
  const align = paint.textAlign.replace(/^-webkit-/, "");
  return {
    ...{ background, backgroundColor: background, color: paint.color },
    ...{ border, borderColor: border, borderStyle: visible ? borderStyle : "" },
    ...{ borderWidth: line, radius: round, borderRadius: round },
    ...Object.fromEntries(
      corners.map((c, i) => [`border${c}Radius`, number(radius[i])]),
    ),
    boxShadow: paint.shadow === "none" ? "None" : "Set elsewhere",
    opacity: String(Math.round(Number(paint.opacity) * 100)),
    ...{ size, fontSize: size },
    ...{ weight: weights[fontWeight] ?? fontWeight, fontWeight },
    lineHeight: lines(paint),
    letterSpacing: letterSpacing === "normal" ? "0" : number(letterSpacing),
    ...{ align, textAlign: align },
  };
}
/** The columns or rows of a grid as the screen has them, in words if they are alike. */
function tracks(css: string, one: string) {
  const sizes = css.split(" ").map(parseFloat);
  if (!sizes.length || sizes.some(Number.isNaN)) return "";
  if (sizes.length === 1) return `1 ${one}`;
  return sizes.every((size) => Math.abs(size - sizes[0]) < 1)
    ? `${sizes.length} equal ${one}s`
    : sizes.map((size) => `${Math.round(size)}px`).join(" ");
}
const sides = ["Top", "Right", "Bottom", "Left"] as const;
/** Four sides in as few words as CSS needs. */
function shorthand([top, right, bottom, left]: readonly string[]) {
  if (left !== right) return [top, right, bottom, left].join(" ");
  if (top !== bottom) return [top, right, bottom].join(" ");
  return top === right ? top : `${top} ${right}`;
}
/**
 * How an element is laid out, by the names of its styles. Empty where a field has a better word for
 * what the browser does on its own.
 */
export function layoutOf(look: Look): Inherited {
  const { display, position, padding, rowGap, columnGap, paint } = look;
  if (!paint) return {};
  const { layout } = paint;
  const said = (name: string) =>
    /^(normal|auto|none)$/.test(layout[name] ?? "") ? "" : number(layout[name]);
  const flex = display.includes("flex");
  const pad = [padding.top, padding.right, padding.bottom, padding.left].map(
    (px) => number(`${px}px`),
  );
  const margin = sides.map((side) => number(layout[`margin${side}`]));
  const [row, column] = [number(`${rowGap}px`), number(`${columnGap}px`)];
  return {
    ...{ display, position, zIndex: said("zIndex") },
    ...(flex && {
      flexDirection: look.direction,
      flexWrap: layout.flexWrap,
    }),
    ...(display.includes("grid") && {
      gridTemplateColumns: tracks(look.columns, "column"),
    }),
    ...{
      alignItems: said("alignItems"),
      justifyContent: said("justifyContent"),
    },
    ...{ gap: row === column ? row : `${row} ${column}` },
    ...{ rowGap: row, columnGap: column },
    ...{ padding: shorthand(pad), margin: shorthand(margin) },
    ...Object.fromEntries(
      sides.flatMap((side, i) => [
        [`padding${side}`, pad[i]],
        [`margin${side}`, margin[i]],
        [
          `border${side}:width`,
          number(`${look.border[side.toLowerCase() as "top"]}px`),
        ],
        [side.toLowerCase(), said(side.toLowerCase())],
      ]),
    ),
    ...Object.fromEntries(
      ["minWidth", "maxWidth", "minHeight", "maxHeight"].map((name) => [
        name,
        said(name) === "0" ? "" : said(name),
      ]),
    ),
    overflow: layout.overflow,
    ...{ flexGrow: layout.flexGrow, flexShrink: layout.flexShrink },
  };
}
/** What is the same for all of them. */
export function mergeInherited(all: readonly Inherited[]): Inherited {
  const [first, ...rest] = all;
  if (!first) return {};
  return Object.fromEntries(
    Object.entries(first).map(([name, value]) => [
      name,
      rest.every((other) => other[name] === value)
        ? value
        : /color|background|^border$/i.test(name)
          ? ""
          : "Mixed",
    ]),
  );
}
const last = (name: string) => name.split("/").at(-1)!;
/** The words for one field, which can be a part such as `radius:TopLeft`. */
export function inheritedFor(all: Inherited, name: string): string {
  const [base, part] = last(name).split(":");
  if (/radius$/i.test(base) && part)
    return all[`border${part as Corner}Radius`];
  return all[base] ?? "";
}
