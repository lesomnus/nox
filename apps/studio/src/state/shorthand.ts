import {
  themeTokens,
  type ThemeTokenKind,
} from "../../../../src/primitives/tokens";
import type { Layer, Property } from "../../../../tooling/catalog";
import type { Paint } from "../frame/protocol";

/*
 * The parts of a value that CSS writes as one: the corners of a radius, and the width, the style
 * and the color of a border, and the lengths of a shadow. Each is edited like a property of its
 * own, by a name such as `radius:TopLeft`, and written as a part of the whole.
 */
export type Scalar = string | number | boolean;
type Value = Scalar | undefined;

export const corners = [
  "TopLeft",
  "TopRight",
  "BottomRight",
  "BottomLeft",
] as const;
export type Corner = (typeof corners)[number];
export const partOfShorthand = (name: string) => {
  const at = name.indexOf(":");
  return at < 0
    ? undefined
    : { base: name.slice(0, at), part: name.slice(at + 1) };
};

/** The words of a value in CSS. What is in parentheses is one of them. */
export function wordsOf(css: string): string[] {
  const words: string[] = [];
  let depth = 0;
  let word = "";
  for (const c of css.trim()) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (/\s/.test(c) && !depth) {
      if (word) words.push(word);
      word = "";
    } else word += c;
  }
  return word ? [...words, word] : words;
}
const isList = (css: string) => {
  const flat = css.replace(/\([^()]*(\([^()]*\)[^()]*)*\)/g, "");
  return flat.includes(",") || flat.includes("/");
};

const namesOf = (kind: ThemeTokenKind): Readonly<Record<string, string>> =>
  themeTokens[kind];
/** A word as a field shows it: the name of a token, a number of pixels, or itself. */
function toValue(word: string, kind: ThemeTokenKind): string | number {
  const tokens = namesOf(kind);
  const token = Object.keys(tokens).find((name) => tokens[name] === word);
  if (token) return token;
  const [, digits] = /^(-?\d*\.?\d+)(?:px)?$/.exec(word) ?? [];
  return digits === undefined || (Number(digits) && !word.endsWith("px"))
    ? word
    : Number(digits);
}
const toWord = (value: string | number, kind: ThemeTokenKind) => {
  const tokens = namesOf(kind);
  if (typeof value === "number") return value ? `${value}px` : "0";
  return Object.hasOwn(tokens, value) ? tokens[value] : value;
};

type Four = [
  string | number,
  string | number,
  string | number,
  string | number,
];
/** The radius of each corner, clockwise from the top left one, or undefined for an ellipse. */
export function cornersOf(value: Value): Four | undefined {
  if (value === undefined) return [0, 0, 0, 0];
  if (typeof value === "number") return [value, value, value, value];
  const text = String(value);
  if (isList(text)) return;
  const words = wordsOf(text).map((word) => toValue(word, "radius"));
  if (!words.length || words.length > 4) return;
  const [a, b = a, c = a, d = b] = words;
  return [a, b, c, d];
}
/** The shortest way to say it. */
export function joinCorners([a, b, c, d]: Four): string | number {
  const all = a === c && b === d ? (a === b ? [a] : [a, b]) : [a, b, c, d];
  if (all.length === 1) return a;
  if (all.length === 4 && b === d) all.pop();
  return all.map((value) => toWord(value, "radius")).join(" ");
}

/** The styles for a border on one side only, clockwise from the top. */
export const borderSides = [
  "borderTop",
  "borderRight",
  "borderBottom",
  "borderLeft",
] as const;
const lineStyles =
  /^(none|hidden|solid|dashed|dotted|double|groove|ridge|inset|outset)$/;
export type Border = {
  width: string | number;
  style: string;
  /** Without one it is the color of the text. */
  color?: string;
};
export const borderStyles = ["solid", "dashed", "dotted", "double", "none"];
/** The parts of a border, or undefined for one that this module does not read. */
export function borderOf(value: Value): Border | undefined {
  const text = String(value ?? "");
  if (Object.hasOwn(namesOf("color"), text))
    return { width: 1, style: "solid", color: text };
  if (isList(text)) return;
  const border: Border = { width: 1, style: "solid" };
  const words = wordsOf(text);
  if (words.length > 3) return;
  for (const word of words) {
    if (lineStyles.test(word)) border.style = word;
    else if (/^[\d.]/.test(word) || /^(thin|medium|thick)$/.test(word))
      border.width = toValue(word, "space");
    else border.color = String(toValue(word, "color"));
  }
  return border;
}
/** A lone token says what a line of one pixel is, where the component knows tokens. */
export function joinBorder({ width, style, color }: Border, tokens: boolean) {
  const known = !!color && Object.hasOwn(namesOf("color"), color);
  if (known && tokens && width === 1 && style === "solid") return color;
  return [
    typeof width === "number" ? `${width}px` : width,
    style,
    ...(color ? [toWord(color, "color")] : []),
  ].join(" ");
}

/**
 * A border after somebody typed `text` in the place of all of it. A lone color changes only the
 * color, because a line without a width and a style is not there.
 */
export function typedBorder(text: string, before: Value, tokens: boolean) {
  const words = wordsOf(text);
  const [word] = words;
  if (words.length !== 1 || !isColorWord(word)) return text;
  return joinBorder(
    { ...(borderOf(before) ?? borderOf("")!), color: word },
    tokens,
  );
}
const isColorWord = (word: string) =>
  !lineStyles.test(word) &&
  !/^[\d.]/.test(word) &&
  !/^(thin|medium|thick|inherit|initial|unset|revert|revert-layer)$/.test(word);

export type Shadow = {
  x: number;
  y: number;
  blur: number;
  spread: number;
  color?: string;
  inset: boolean;
};
/** The parts of a single shadow in pixels, or undefined for anything else. */
export function shadowOf(value: Value): Shadow | undefined {
  const text = String(value ?? "");
  if (!text || isList(text)) return;
  const lengths: number[] = [];
  let color: string | undefined;
  let inset = false;
  for (const word of wordsOf(text)) {
    const length = toValue(word, "space");
    if (word === "inset") inset = true;
    else if (typeof length === "number") lengths.push(length);
    else if (color === undefined) color = String(toValue(word, "color"));
    else return;
  }
  if (lengths.length < 2 || lengths.length > 4) return;
  const [x, y, blur = 0, spread = 0] = lengths;
  return { x, y, blur, spread, color, inset };
}
export function joinShadow({ x, y, blur, spread, color, inset }: Shadow) {
  const px = (n: number) => (n ? `${n}px` : "0");
  return [
    ...(inset ? ["inset"] : []),
    ...[x, y].map(px),
    ...(blur || spread ? [px(blur)] : []),
    ...(spread ? [px(spread)] : []),
    ...(color ? [toWord(color, "color")] : []),
  ].join(" ");
}
/** What a new shadow is. The theme has none. */
export const newShadow: Shadow = {
  ...{ x: 0, y: 4, blur: 12, spread: 0 },
  ...{ color: "rgb(0 0 0 / 0.25)", inset: false },
};

/** The sides that `padding` says with several values, and the axes, which stand for two of them. */
const sides = ["Top", "Right", "Bottom", "Left"];
const axes: Record<string, readonly string[]> = {
  X: ["Left", "Right"],
  Y: ["Top", "Bottom"],
};
/** Which of the words of a value for four sides is about one of them. */
export const wordOfSide = (side: string, count: number) => {
  const at = sides.indexOf(side);
  // A side that is missing has the value of the opposite one.
  return count < 2 ? 0 : at < count ? at : at - 2;
};
const lengthsOf = (value: Value) =>
  typeof value === "string" ? wordsOf(value) : [];
/** Whether a padding has more than one value. */
export const hasSeveral = (value: Value) => lengthsOf(value).length > 1;
/** What a padding says about a side. */
export function sideOf(value: Value, side: string): Value {
  const words = lengthsOf(value);
  if (words.length < 2) return value;
  return toValue(words[wordOfSide(side, words.length)], "space");
}
function withSides(value: Value, part: string, next: Value) {
  const words = lengthsOf(value);
  const word = toWord((next ?? 0) as string | number, "space");
  const mine = axes[part] ?? [part];
  // As few words as there were, unless this side has the one of the opposite side.
  const all = sides.map((side) =>
    mine.includes(side)
      ? word
      : (words[wordOfSide(side, words.length)] ??
        toWord(value as string, "space")),
  );
  const [top, right, bottom, left] = all;
  if (words.length > 3 || right !== left) return all.join(" ");
  if (words.length > 2 || top !== bottom) return all.slice(0, 3).join(" ");
  return `${top} ${right}`;
}

const kindOf = (base: string) =>
  /padding$/i.test(base)
    ? "padding"
    : /radius$/i.test(base)
      ? "radius"
      : /shadow$/i.test(base)
        ? "shadow"
        : "border";

/** What the file says about a part. */
export function partValue({ name, value }: Property, part: string): Value {
  if (value === undefined) return;
  switch (kindOf(name)) {
    case "padding":
      return sideOf(value, (axes[part] ?? [part])[0]);
    case "radius":
      return cornersOf(value)?.[corners.indexOf(part as Corner)];
    case "border":
      return borderOf(value)?.[part as keyof Border];
    case "shadow":
      return shadowOf(value)?.[part as keyof Shadow];
  }
}
/**
 * The whole with another value for a part. Undefined if it cannot be taken apart. `paint` is how
 * the element looks, for what the file does not say.
 */
export function withPartValue(
  base: Property,
  part: string,
  value: Value,
  paint?: Paint,
): Value {
  const own = base.value as Value;
  switch (kindOf(base.name)) {
    case "padding":
      return withSides(own, part, value);
    case "radius": {
      // What a style sheet says about the other corners would be lost.
      const all = cornersOf(own ?? paint?.radius.join(" "));
      if (!all) return;
      all[corners.indexOf(part as Corner)] = (value ?? 0) as string | number;
      return joinCorners(all);
    }
    case "border": {
      const border = borderOf(own);
      if (!border) return;
      return joinBorder(
        { ...border, [part]: value ?? borderOf("")![part as keyof Border] },
        !!base.tokens,
      );
    }
    case "shadow":
      return joinShadow({
        ...(shadowOf(own) ?? newShadow),
        [part]: value ?? (part === "color" ? undefined : 0),
      });
  }
}
/**
 * Values with the parts put into what they belong to. `paintOf` tells how the element looks now.
 */
export function wholeValues<V>(
  layer: Layer | undefined,
  values: Readonly<Record<string, V>>,
  paintOf: () => Paint | undefined,
): Record<string, V> {
  if (!Object.keys(values).some((name) => name.includes(":"))) return values;
  const next: Record<string, V> = {};
  for (const [name, value] of Object.entries(values)) {
    const at = partOfShorthand(name);
    if (!at) {
      next[name] = value;
      continue;
    }
    const base = layer?.fields.find((f) => f.name === at.base);
    if (!base) continue;
    const before = Object.hasOwn(next, at.base)
      ? ({ ...base, value: next[at.base] } as Property)
      : base;
    const whole = withPartValue(before, at.part, value as Value, paintOf());
    if (whole !== undefined) next[at.base] = whole as V;
  }
  return next;
}

const pixels = { kind: "number", unit: "px" } as const;
/** A part as a property that the fields of the inspector take. */
export function partField(base: Property, part: string): Property {
  const { value: _, tokens, palette, keywords, ...rest } = base;
  const mixed = (base as { mixed?: true }).mixed;
  const color = {
    kind: "color",
    css: true,
    tokens: tokens ?? "color",
  } as const;
  const spec =
    part === "color"
      ? { ...color, syntax: "color" as const }
      : part === "style"
        ? { kind: "choice" as const, options: borderStyles }
        : kindOf(base.name) === "padding"
          ? { ...pixels, css: true, tokens }
          : kindOf(base.name) === "radius"
            ? { ...pixels, css: true, tokens: "radius" as const }
            : {
                ...pixels,
                ...(/^(x|y|spread)$/.test(part) && { signed: true }),
              };
  return {
    ...{ locked: rest.locked, line: rest.line, unlock: rest.unlock },
    ...spec,
    ...(mixed && { mixed }),
    name: `${base.name}:${part}`,
    value: partValue(base, part),
  } as Property;
}
