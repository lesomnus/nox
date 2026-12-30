import {
  themeTokens,
  type ThemeTokenKind,
} from "../../../../src/primitives/tokens";
import {
  infoOf,
  type Layer,
  type NodeCommand,
  type PropField,
  type Property,
  type Scalar,
  type SourceComponent,
} from "../../../../tooling/catalog";
import { valid } from "../source/value";
import { isPrimitive, sourceName, toSource } from "./html";
import { attributesOf } from "./lint";
import { splitName } from "./parts";
import { borderOf, joinBorder, wordsOf } from "./shorthand";
import { childrenOf, parentOf, subtreeEnd } from "./tree";

/*
 * Finds values that somebody put in the quick way and that the project has a better place for. It
 * only reads: what comes of a finding is an ordinary edit, or a request to the assistant.
 */

/**
 * - `token`: a raw value where the property takes a token, and one is equal or near.
 * - `property`: a member of `style` that the component has a property for.
 * - `default`: a value that applies anyway.
 * - `class`: a member of `style` that a class of the element says as well. What a class could say
 *   that the element does not have yet, such as a utility, would be another suggestion of this kind.
 * - `wrapper`: a container that does nothing.
 * - `repeat`: the same raw value or `style` on several layers.
 * - `override`: a `style` against the look that a component brings, or a margin next to a `gap`.
 * - `condition`: a value that wins over a rule for some widths, for hover and so on, which then does
 *   nothing.
 * - `unused`: a component of the file that nothing uses any more.
 */
export type FindingKind =
  | "token"
  | "property"
  | "default"
  | "class"
  | "wrapper"
  | "repeat"
  | "override"
  | "condition"
  | "unused";
/** What the screen shows after a finding is applied. */
export type Look =
  | "same"
  /** A length is so much larger, or smaller. */
  | { px: number }
  /** Another color, both as `#rrggbb`. */
  | { from: string; to: string }
  /** It should be the same, but something that this cannot see decides. */
  | { check: string };
export type Finding = {
  kind: FindingKind;
  /** One layer, or all that have the same. */
  layers: string[];
  /** As the fields of the layer are called. Empty for a wrapper. */
  property: string;
  /** What the file has. */
  has: string;
  /** What it could have instead. */
  to?: string;
  /** What that is in the screen now, such as `16` or `#181818`. */
  worth?: string;
  /** What does it. Without any, somebody has to decide. */
  commands: NodeCommand[];
  look: Look;
  note?: string;
  /** For a value that no token comes near: those on both sides, for somebody to choose from. */
  choices?: Choice[];
  /** Tokens that fit as well as each other, so that only somebody can tell which one is meant. */
  either?: Option[];
};
/** One of several values, with what sets it. */
export type Option = Pick<Choice, "to" | "commands"> & { worth?: string };
export type Choice = {
  to: string;
  worth: string;
  /** So much larger, or smaller. */
  px: number;
  commands: NodeCommand[];
};
/** Whether it can be applied without anybody looking at it. */
export const isExact = ({ look, commands }: Finding) =>
  look === "same" && commands.length > 0;

/** What somebody can choose from, where more than one value would do. */
export const optionsOf = ({ choices, either }: Finding): readonly Option[] =>
  either ?? choices ?? [];
/** Whether there is one thing to apply, which can also change the look. */
export const isReady = (finding: Finding) =>
  finding.commands.length > 0 && !optionsOf(finding).length;
/** Whether Studio does not know what would be better. */
export const isOpen = (finding: Finding) =>
  !finding.commands.length && !optionsOf(finding).length;

export const titles: Readonly<Record<FindingKind, string>> = {
  token: "Raw values with a token",
  property: "Styles with a property",
  default: "Say nothing new",
  class: "Styles that a class says",
  wrapper: "Containers that do nothing",
  repeat: "The same in several places",
  override: "Styles against the component",
  condition: "Win over a rule for a width or a state",
  unused: "Not used any more",
};

/** What an element gets from the ones around it. */
export type Around = { color?: Channels; fontSize?: number };
export type Channels = { r: number; g: number; b: number; a: number };
export type Context = {
  /** What a token is in the screen now, in pixels. */
  px(kind: ThemeTokenKind, token: string): number | undefined;
  /** A token of the kind `color`, or a color in CSS. */
  color(value: string): Channels | undefined;
  /** What a layer gets from around it, as measured. Nothing if the frame does not say. */
  around?(layer: Layer): Around | undefined;
  /** What the classes of an element say, with the names of CSS. The last one counts. */
  declared?(layer: Layer): readonly { name: string; value: string }[];
  /** The rules under a condition that a field wins over, such as `32px` `from 768px up`. */
  beaten?(
    layer: Layer,
    name: string,
  ): readonly { value: string; when: string; by: string }[];
};

export const hex = ({ r, g, b, a }: Channels) =>
  "#" +
  [r, g, b, ...(a < 1 ? [a * 255] : [])]
    .map((part) => Math.round(part).toString(16).padStart(2, "0"))
    .join("");
/** Reads the ways to write a color that need no browser. */
export function readColor(css: string): Channels | undefined {
  const [, digits] = /^#([\da-f]{3,8})$/i.exec(css) ?? [];
  if (digits && [3, 4, 6, 8].includes(digits.length)) {
    const parts =
      digits.length < 5 ? [...digits].map((d) => d + d) : digits.match(/../g)!;
    const [r, g, b, a = 255] = parts.map((p) => parseInt(p, 16));
    return { r, g, b, a: a / 255 };
  }
  const [, numbers] = /^rgba?\(([\d.\s,/%]+)\)$/i.exec(css) ?? [];
  if (!numbers) return;
  const parts = numbers.match(/[\d.]+%?/g) ?? [];
  if (parts.length < 3 || parts.length > 4) return;
  const [r, g, b, a = 1] = parts.map((part, i) =>
    part.endsWith("%")
      ? (parseFloat(part) / 100) * (i < 3 ? 255 : 1)
      : Number(part),
  );
  return { r, g, b, a };
}
function lab({ r, g, b }: Channels) {
  const [R, G, B] = [r, g, b].map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
/** How different two colors look, in Oklab. Next to each other, 0.02 can just be seen. */
export function colorDistance(a: Channels, b: Channels) {
  const [x, y] = [lab(a), lab(b)];
  return Math.hypot(...x.map((v, i) => v - y[i]), a.a - b.a);
}
/** Whether two colors have the same name in everyday words, such as red, or are both gray. */
function isAlike(a: Channels, b: Channels) {
  const [x, y] = [a, b].map((c) => {
    const [, green, blue] = lab(c);
    return { hue: Math.atan2(blue, green), strong: Math.hypot(green, blue) };
  });
  if (x.strong < 0.04 || y.strong < 0.04)
    return x.strong < 0.04 && y.strong < 0.04 && colorDistance(a, b) < 0.2;
  const by = Math.abs(x.hue - y.hue);
  return Math.min(by, 2 * Math.PI - by) < 0.35;
}
/** A color by its name, which nobody picked with care. */
const isNamed = (value: Scalar) =>
  typeof value === "string" &&
  /^[a-z]+$/i.test(value) &&
  !Object.hasOwn(themeTokens.color, value) &&
  !/^(currentcolor|transparent|inherit|initial|unset|revert)$/i.test(value);

/** How far a value may be from a token that somebody probably meant. */
const nearPx: Partial<Record<ThemeTokenKind, number>> = {
  space: 3,
  radius: 3,
  fontSize: 1,
  iconSize: 2,
};
const NEAR_SHARE = 0.25;
/** So much is near on small values too, of which it is a large share. */
const NEAR_PX = 2;
/** The sizes of titles are further apart than those of texts. */
const nearOf = (kind: ThemeTokenKind, px: number) =>
  Math.min(
    kind === "fontSize" && px > 16 ? 2 : (nearPx[kind] ?? 0),
    Math.max(px * NEAR_SHARE, NEAR_PX),
  );
const NEAR_COLOR = 0.03;
/** What each color is for. One that only looks the same would be wrong in the other theme. */
const roles = {
  fill: [
    ..."canvas surface raised field selected".split(" "),
    ..."brand success danger".split(" "),
  ],
  line: ["line", "line-strong", "brand", "success", "danger"],
  text: [
    ..."text value muted subtle".split(" "),
    ..."brand success danger".split(" "),
  ],
};
export const plain = (name: string) => name.replace(/^style\//, "");
const roleOf = (layer: Layer, name: string) =>
  /^(background|placeholder)/.test(plain(name))
    ? roles.fill
    : /^border/.test(plain(name)) || layer.name === "Divider"
      ? roles.line
      : roles.text;

type Match =
  | {
      token: string;
      look: Look;
      /** Those that come as near. */
      ties: { token: string; worth: string }[];
      /** What the property takes for a token, if that is more than its name. */
      as?: (token: string) => string;
    }
  /** Several tokens have this value, and only their meaning tells them apart. */
  | { equal: string[] };
const pixelsOf = (value: Scalar | undefined) => {
  if (typeof value === "number") return value;
  const [, digits] = /^(\d*\.?\d+)px$/.exec(String(value ?? "")) ?? [];
  return digits === undefined ? undefined : Number(digits);
};
const cssOf = (kind: ThemeTokenKind): Readonly<Record<string, string>> =>
  themeTokens[kind];

/** The token that a raw value stands for, or nothing if none comes near. */
function match(
  { px, color }: Context,
  kind: ThemeTokenKind,
  value: Scalar,
  role: readonly string[],
): Match | undefined {
  const css = cssOf(kind);
  if (Object.hasOwn(css, String(value))) return;
  const names = Object.keys(css);
  // Its variable, which is the same in every theme.
  const own = names.find((name) => css[name] === value);
  if (own) return { token: own, look: "same", ties: [] };
  if (kind === "color") {
    const mine =
      typeof value === "string" &&
      (isNamed(value) || !/var\(|^[a-z-]+$/i.test(value))
        ? color(value)
        : undefined;
    // Nothing to see is no color of the theme.
    if (!mine?.a) return;
    const all = names
      .filter((name) => role.includes(name))
      .flatMap((name) => {
        const theirs = color(name);
        return theirs
          ? [{ name, hex: hex(theirs), distance: colorDistance(mine, theirs) }]
          : [];
      })
      .sort((a, b) => a.distance - b.distance);
    const equal = all.filter((t) => t.hex === hex(mine));
    if (equal.length > 1) return { equal: equal.map((t) => t.name) };
    if (equal.length) return { token: equal[0].name, look: "same", ties: [] };
    const [nearest] = all;
    const best =
      nearest?.distance <= NEAR_COLOR || !isNamed(value)
        ? nearest
        : all.find((t) => isAlike(mine, color(t.name)!));
    return best && (best.distance <= NEAR_COLOR || isNamed(value))
      ? {
          token: best.name,
          look: { from: hex(mine), to: best.hex },
          ties: all
            .slice(1)
            .filter((t) => t.distance - best.distance < 0.005)
            .map((t) => ({ token: t.name, worth: t.hex })),
        }
      : undefined;
  }
  const mine = pixelsOf(value);
  if (!mine || mine < 0) return;
  const all = names.flatMap((name) => {
    const theirs = px(kind, name);
    return theirs === undefined ? [] : [{ name, by: theirs - mine }];
  });
  const equal = all.filter((t) => !t.by);
  if (equal.length > 1) return { equal: equal.map((t) => t.name) };
  if (equal.length) return { token: equal[0].name, look: "same", ties: [] };
  const limit = nearOf(kind, mine);
  // Of two that are as near, the larger one. What the file uses already does not decide, because
  // that changes with each finding that somebody applies.
  const near = all
    .filter((t) => Math.abs(t.by) <= limit)
    .sort((a, b) => Math.abs(a.by) - Math.abs(b.by) || b.by - a.by);
  const [best] = near;
  return (
    best && {
      token: best.name,
      look: { px: best.by },
      ties: near
        .filter((t) => t !== best && Math.abs(t.by) === Math.abs(best.by))
        .map((t) => ({ token: t.name, worth: String(mine + t.by) })),
    }
  );
}

/** From here on, a radius is made to be round whatever the size. */
const ROUND = 999;
type Side = { token: string; worth: number; px: number };
/** The tokens on both sides of a length that none comes near, or the last one before it. */
function sidesOf({ px }: Context, kind: ThemeTokenKind, value: Scalar) {
  const mine = pixelsOf(value);
  if (kind === "color" || !mine || mine < 0 || mine >= ROUND) return;
  const all = Object.keys(cssOf(kind))
    .flatMap((token): Side[] => {
      const worth = px(kind, token);
      // Fully round is no size.
      if (worth === undefined || worth >= ROUND) return [];
      return [{ token, worth, px: worth - mine }];
    })
    .sort((a, b) => a.worth - b.worth);
  const less = all.filter((t) => t.px < 0).at(-1);
  const more = all.find((t) => t.px > 0);
  if (!less && !more) return;
  const named = ({ token, worth }: Side) => `${token} (${worth})`;
  const text =
    less && more
      ? `${mine} is between ${named(less)} and ${named(more)}.`
      : less
        ? `${mine} is more than ${named(less)}, the largest one.`
        : `${mine} is less than ${named(more!)}, the smallest one.`;
  return { text, sides: [less, more].filter((s) => s !== undefined) };
}

const fieldOf = (layer: Layer | undefined, name: string) =>
  layer?.fields.find((f) => f.name === name);
/** Whether the file says something about a property, with a value or with code. */
const isSet = (layer: Layer | undefined, name: string) => {
  const field = fieldOf(layer, name);
  return (
    !!field &&
    (field.value !== undefined ||
      !!field.parts ||
      (field.locked !== undefined && !field.unlock))
  );
};
/** A value that is there as a literal, and not as a class or as code. */
const literal = (field: Property) =>
  field.value !== undefined &&
  field.utility === undefined &&
  (field.locked === undefined || !!field.unlock);

function write(
  layer: Layer,
  name: string,
  value: Scalar | undefined,
): NodeCommand {
  const { name: own, path } = splitName(sourceName(layer, name));
  const at = { id: layer.id, name: own, ...(path.length && { path }) };
  return value === undefined
    ? { type: "unset", ...at }
    : { type: "set", ...at, value: toSource(layer, name, value) };
}
const told = (value: Scalar) =>
  typeof value === "number" ? String(value) : `"${value}"`;

const boxes =
  "Box Stack Grid GridItem Layer LayerItem AspectRatio Container".split(" ");
const sizes = "width height minWidth maxWidth minHeight maxHeight".split(" ");
const items = { flexGrow: "grow", flexShrink: "shrink" };
const same = (...names: string[]) =>
  Object.fromEntries(names.map((name) => [name, name]));
const box: Readonly<Record<string, string>> = {
  ...same("padding", "paddingTop", "paddingRight"),
  ...same("paddingBottom", "paddingLeft", "border", "color", "overflow"),
  ...same("background", ...sizes),
  ...{ backgroundColor: "background", borderRadius: "radius", ...items },
};
const gaps = same("gap", "rowGap", "columnGap");
/** The property that says the same as a member of `style`. */
const properties: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  ...Object.fromEntries(boxes.map((name) => [name, box])),
  Stack: {
    ...{ ...box, ...gaps, alignItems: "align", justifyContent: "justify" },
    ...{ flexWrap: "wrap", flexDirection: "direction" },
  },
  Grid: { ...box, ...gaps, alignItems: "align" },
  Text: {
    ...{ ...same("color", ...sizes), ...items, fontSize: "size" },
    ...{ fontWeight: "weight", textAlign: "align" },
  },
  Image: { ...same(...sizes), ...items, borderRadius: "radius" },
  Icon: same("color"),
};
const weights: Readonly<Record<string, string>> = {
  ...{ normal: "regular", bold: "bold" },
  ...{ 400: "regular", 500: "medium", 600: "semibold", 700: "bold" },
};
const words: Readonly<Record<string, Readonly<Record<string, Scalar>>>> = {
  flexWrap: { wrap: true, nowrap: false },
  textAlign: { left: "start", right: "end" },
  alignItems: { "flex-start": "start", "flex-end": "end" },
  justifyContent: { "flex-start": "start", "flex-end": "end" },
};
const translated = (member: string, value: Scalar): Scalar | undefined =>
  member === "fontWeight"
    ? weights[String(value)]
    : (words[member]?.[String(value)] ?? value);
/** What the component does anyway, whatever its properties say. */
const always: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  ...Object.fromEntries(
    boxes.map((name) => [name, { boxSizing: "border-box" }]),
  ),
  Stack: { display: "flex", boxSizing: "border-box" },
  Grid: { display: "grid", boxSizing: "border-box" },
  Text: { margin: "0", overflowWrap: "break-word" },
};

/** How large the text of a variant is next to the text around it. */
const scales: Readonly<Record<string, number>> = {
  ...{ body: 1, title: 1.5, heading: 1.2, subheading: 1 },
  ...{ muted: 1, caption: 0.85, mono: 1 },
};
const strong = ["title", "heading", "subheading"];
/** Elements that have a color of the browser, whatever is around them. */
const colored = /^(a|button|input|select|textarea|mark|option|legend)$/;
/** The variant of a Text, or nothing if code decides. */
const variantOf = (layer: Layer) => {
  const field = fieldOf(layer, "variant");
  return field?.locked ? undefined : String(field?.value ?? "body");
};
/** What the elements around a layer give it, as far as the file tells. */
function colorAround(
  layers: readonly Layer[],
  layer: Layer,
  { color }: Context,
): Channels | undefined {
  // One that others can use may be inside of anything.
  if (layers.filter((l) => !l.depth).length > 1) return;
  let at = parentOf(layers, layer.id);
  if (!at) return;
  for (; at; at = parentOf(layers, at.id)) {
    if (!at.html && !isPrimitive(at)) return;
    if (at.html && colored.test(at.name)) return;
    if (isSet(at, "className")) return;
    for (const name of ["style/color", "color"]) {
      const field = fieldOf(at, name);
      if (!field || !isSet(at, name)) continue;
      return literal(field) ? color(String(field.value)) : undefined;
    }
    if (at.name === "Text" && /^(muted|caption)$/.test(variantOf(at) ?? ""))
      return color("muted");
  }
  return color("text");
}
/** What a text shows without a color or a size of its own. */
function without(
  layers: readonly Layer[],
  layer: Layer,
  context: Context,
): Around {
  if (!layer.html && !isPrimitive(layer)) return {};
  if (layer.html && colored.test(layer.name)) return {};
  if (isSet(layer, "className")) return {};
  const around = context.around?.(layer);
  const color = around?.color ?? colorAround(layers, layer, context);
  if (layer.html) return { color };
  if (layer.name !== "Text") return { color };
  const variant = variantOf(layer);
  if (!variant) return {};
  return {
    color: /^(muted|caption)$/.test(variant) ? context.color("muted") : color,
    fontSize: around?.fontSize && around.fontSize * (scales[variant] ?? NaN),
  };
}

/** The lengths and colors that two members of `style` both decide. */
const groups = [
  /^padding/,
  /^background/,
  /^border.*Radius$/,
  /^border(?!.*Radius)/,
  /gap$/i,
  /^flex(Grow|Shrink|Basis)?$/,
  /^overflow/,
];
const alone =
  /^(padding|border)(Top|Right|Bottom|Left)|^(row|column)Gap$|^flex./;
const overlaps = (a: string, b: string) =>
  a !== b &&
  !(alone.test(a) && alone.test(b)) &&
  groups.some((group) => group.test(a) && group.test(b));

/** Why a property may not look like the member of `style` that it takes the place of. */
function doubtOf(
  layers: readonly Layer[],
  layer: Layer,
  member: string,
  target: string,
  value: Scalar,
): string | undefined {
  const { name } = layer;
  if (isSet(layer, "className"))
    return "a class of the element can win over a property";
  const members = layer.fields
    .filter((f) => f.name.startsWith("style/"))
    .filter((f) => f.value !== undefined || f.locked !== undefined || f.parts)
    .map((f) => plain(f.name));
  if (members.some((m) => /^\d+$/.test(m)))
    return "code adds more to this style";
  const other = members.find((m) => overlaps(m, member));
  if (other) return `the style also has ${other}`;
  const wins =
    target === "padding"
      ? /^padding./
      : target === "gap"
        ? /^(row|column)Gap$/
        : undefined;
  const winner = layer.fields.find(
    (f) => wins?.test(f.name) && isSet(layer, f.name),
  );
  if (winner) return `${winner.name} would win over ${target}`;
  if (fieldOf(layer, target)?.responsive && isSet(layer, "below"))
    return "the rules for narrow widths would apply again";
  if (target === "direction")
    return "what is inside takes its size from the direction";
  if (member === "backgroundColor" && isSet(layer, target))
    return "the property has another background";
  if (name === "GridItem" && target === "minWidth")
    return "a GridItem has a minimum of its own";
  if (name === "Container" && target === "maxWidth")
    return "the property leaves the gutters out";
  if (name === "Text" && [...sizes, "align"].includes(target))
    return "a Text with this property is a block";
  if (target !== "width" && target !== "height") return;
  if (name === "Image") return "the image takes it as an attribute";
  if (isSet(layer, target)) return `the property ${target} has another value`;
  if (pixelsOf(value) === undefined) return;
  // A fixed size of a property does not give way in the direction of the Stack around it.
  const parent = parentOf(layers, layer.id);
  const flows = parent?.html || (parent && infoOf(parent.name));
  if (!parent || !flows || layer.prop !== undefined)
    return "a fixed size does not shrink in a row";
  if (parent.name !== "Stack") return;
  const direction = fieldOf(parent, "direction");
  const main = direction?.value === "row" ? "width" : "height";
  return isSet(parent, "below") ||
    (direction?.locked !== undefined && !direction.unlock) ||
    main === target
    ? "a fixed size does not shrink"
    : undefined;
}

/** Without a class for them, these fall back to what the browser does, and a class of the app wins. */
const unsaid = ["gap", "align", "justify"];

/** What is wrapped by a container that has no property and holds nothing else. */
function onlyChild(source: string, layers: readonly Layer[], layer: Layer) {
  if (layer.name !== "Stack" && layer.name !== "Box") return;
  if (!isPrimitive(layer) || layer.index === undefined) return;
  if (!/^<\s*[\w.$]+\s*>$/.test(layer.opening)) return;
  const [child, ...more] = childrenOf(layers, layer.id);
  if (!child || more.length || child.placement) return;
  const inner = source.slice(layer.start + layer.opening.length, layer.end);
  const rest =
    inner.slice(0, child.start - layer.start - layer.opening.length) +
    inner.slice(child.end - layer.start - layer.opening.length);
  return /^\s*<\/[\w.$]+\s*>$/.test(rest) ? child : undefined;
}
const placed = [
  ...[...sizes, "overflow", "grow", "shrink", "basis"],
  ...["alignSelf", "justifySelf"],
];
/** A block in a column is where its wrapper was. Anything else can depend on it. */
function wrapperLook(
  layers: readonly Layer[],
  layer: Layer,
  child: Layer,
): Look {
  const parent = parentOf(layers, layer.id);
  const block = ["Stack", "Box", "Grid"].includes(child.name);
  const free = !placed.some((name) => isSet(child, name));
  const plainly = !isSet(child, "className") && !isSet(child, "style");
  const column =
    !!parent &&
    isPrimitive(parent) &&
    !isSet(parent, "className") &&
    (parent.name === "Box" ||
      (parent.name === "Stack" &&
        !isSet(parent, "below") &&
        fieldOf(parent, "direction")?.value !== "row" &&
        fieldOf(parent, "direction")?.locked === undefined));
  return isPrimitive(child) && block && free && plainly && column
    ? "same"
    : { check: "what is inside is laid out by the parent then" };
}

/** What a component of Nox decides itself, so that all of its uses look alike. */
const looks =
  /^(padding|margin|gap|background|color$|font|border|boxShadow$|line|letter)/;
type Member = { name: string; value: Scalar };
/** The plain members of a `style` that no field is there for. */
function membersOf(layer: Layer): Member[] {
  const style = attributesOf(layer.opening).find((a) => a.name === "style");
  if (!style?.text || !/^\{\s*\{[^{}]*\}\s*\}$/.test(style.text)) return [];
  const member =
    /(?<=[{,]\s*)([A-Za-z]+)\s*:\s*(?:"([^"]*)"|'([^']*)'|(-?[\d.]+))\s*(?=[,}])/g;
  return [...style.text.matchAll(member)].map(([, name, a, b, digits]) => ({
    name,
    value: digits === undefined ? (a ?? b) : Number(digits),
  }));
}
/** The kind of token that a member of `style` could have. */
const kindOf = (member: string): ThemeTokenKind | undefined =>
  /^(color|background|backgroundColor|borderColor)$/.test(member)
    ? "color"
    : undefined;
function overrideOf(
  layers: readonly Layer[],
  layer: Layer,
  { name, value }: Member,
): Finding {
  const parent = parentOf(layers, layer.id);
  const gap = parent && /^(Stack|Grid)$/.test(parent.name);
  const note = name.startsWith("margin")
    ? gap
      ? `The gap of the ${parent.name} around it makes the distances.`
      : "A Stack with a gap around it could make this distance."
    : layer.name === "Card" && name === "padding"
      ? "Card brings its own. Its bodyPadding is for what is inside."
      : `${layer.name} brings its own, so that all of them look alike.`;
  return {
    ...{ kind: "override", layers: [layer.id], property: `style/${name}` },
    ...{ has: told(value), commands: [], note },
    look: { check: "it looks different without" },
  };
}

/** The two values of a padding such as `8px 16px`, first the one for the top and the bottom. */
function axesOf(value: Scalar): [Scalar, Scalar] | undefined {
  const all = wordsOf(String(value));
  const [top, side = top, bottom = top, left = side] = all;
  if (all.length < 2 || all.length > 4 || top !== bottom || side !== left)
    return;
  if (top === side) return;
  const [y, x] = [top, side].map((word) => (word === "0" ? 0 : pixelsOf(word)));
  return y === undefined || x === undefined ? undefined : [y, x];
}

/** Whoever wrote the value may not know of the rule, and only they can tell which one is meant. */
function conditionOf(
  layer: Layer,
  { name, value }: Property,
  { beaten }: Context,
): Finding[] {
  const rules = beaten?.(layer, name) ?? [];
  if (!rules.length) return [];
  const said = rules.map((r) => `${r.by}, which says ${r.value} ${r.when}`);
  return [
    {
      ...{ kind: "condition", layers: [layer.id], property: name },
      ...{ has: told(value!), commands: [] },
      look: { check: "it looks different where the rule applies" },
      note: `It wins over ${said.join(", and over ")}.`,
    },
  ];
}

/** The components of a file that only themselves, or others that nothing uses, still name. */
function unusedIn(source: string, components: readonly SourceComponent[]) {
  const unused: SourceComponent[] = [];
  // Without one that others can import, what the file is for is not known.
  if (!components.some((c) => c.exports?.length)) return unused;
  for (;;) {
    const next = components.find((c) => {
      if (c.exports?.length || !c.top || unused.includes(c)) return false;
      let rest = "";
      let at = 0;
      for (const { start, end } of components) {
        if (![...unused, c].some((u) => u.start === start) || start < at)
          continue;
        rest += source.slice(at, start);
        at = end;
      }
      rest = (rest + source.slice(at))
        .replace(/\/\*[^]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      const name = c.name.replaceAll("$", "\\$");
      return !new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(rest);
    });
    if (!next) return unused;
    unused.push(next);
  }
}

const REPEATED = 3;
/** Everything untidy in a file, in the order of its layers. */
export function findUntidy(
  source: string,
  layers: readonly Layer[],
  context: Context,
  components: readonly SourceComponent[] = [],
): Finding[] {
  // The text and the layers arrive separately and can differ briefly.
  if (layers.some((l) => !source.startsWith(l.opening, l.start))) return [];
  const found: Finding[] = [];
  /** Raw values that no token comes near, by what they are. */
  type Use = {
    layer: Layer;
    name: string;
    kind: ThemeTokenKind;
    value: Scalar;
    writes?: (token: string) => NodeCommand[];
  };
  const loose = new Map<string, Use[]>();
  const styles = new Map<string, Layer[]>();
  const tokenOf = (layer: Layer, name: string, spec: PropField, v: Scalar) => {
    const { tokens } = spec;
    // A basis is a size, which is no distance between things.
    if (!tokens || tokens === "font" || name === "basis") return;
    const role = roleOf(layer, name);
    if (!/^border$/.test(plain(name))) return match(context, tokens, v, role);
    const border = borderOf(v);
    const at = border?.color && match(context, tokens, border.color, role);
    if (!border || !at || "equal" in at) return at || undefined;
    // A line in another style keeps its width, with the variable of the color.
    const as = (color: string) => joinBorder({ ...border, color }, true);
    return { ...at, as };
  };
  const wrappers = new Set<string>();
  const countLoose = (
    layer: Layer,
    name: string,
    kind: ThemeTokenKind | undefined,
    value: Scalar,
    /** What writes a token in its place. Without it, it may not look as the token says. */
    writes?: Use["writes"],
  ) => {
    if (!kind || !isRaw(context, kind, value) || name === "basis") return;
    const key = `${kind} ${value}`;
    loose.set(key, [
      ...(loose.get(key) ?? []),
      { layer, name, kind, value, writes },
    ]);
  };
  /** What the `style` of a component says that has no property for it. */
  const restyled = (layer: Layer, members: readonly Member[]) => {
    for (const member of members) {
      if (!looks.test(member.name) || member.value === 0) continue;
      found.push(overrideOf(layers, layer, member));
      countLoose(layer, member.name, kindOf(member.name), member.value);
    }
  };
  const nothing = (
    layer: Layer,
    name: string,
    value: Scalar,
    why: string,
    doubt?: string,
  ): Finding => ({
    ...{ kind: "default", layers: [layer.id], property: name },
    ...{ has: told(value), to: `nothing, ${why}` },
    commands: [write(layer, name, undefined)],
    look: doubt ? { check: doubt } : "same",
  });
  /** A color, a size or a weight that a text has without saying so, or nearly has. */
  const inherited = (layer: Layer, field: Property): Finding | undefined => {
    const { name } = field;
    const value = field.value!;
    const member = plain(name);
    const bare = without(layers, layer, context);
    // The property is there as well, and would count then.
    const other = { color: "color", fontSize: "size", fontWeight: "weight" };
    const prop = other[member as keyof typeof other];
    const said = name.startsWith("style/") && prop && !!moreOf(layer)[prop];
    if (said || (!name.startsWith("style/") && moreOf(layer)[`style/${name}`]))
      return;
    if (member === "color") {
      const mine = context.color(String(value));
      if (!bare.color || !mine?.a || String(value) in themeTokens.color) return;
      if (/^var\(/.test(String(value))) return;
      const [from, to] = [hex(mine), hex(bare.color)];
      const at = match(context, "color", value, roles.text);
      const token = at && "token" in at ? context.color(at.token) : undefined;
      if (from !== to && (!token || hex(token) !== to)) return;
      return {
        ...nothing(layer, name, value, "it has this color anyway"),
        ...(from !== to && {
          ...{ to: "nothing", worth: to, look: { from, to } },
          note: "It gets this color from around it.",
        }),
      };
    }
    if (/weight/i.test(member)) {
      const variant = layer.name === "Text" ? variantOf(layer) : undefined;
      const heavy = value === "semibold" || String(value) === "600";
      return heavy && variant && strong.includes(variant)
        ? nothing(layer, name, value, `the variant ${variant} has it`)
        : undefined;
    }
    const mine = pixelsOf(value);
    if (layer.name !== "Text" || !mine || !bare.fontSize) return;
    const by = Math.round((bare.fontSize - mine) * 100) / 100;
    if (!by) return nothing(layer, name, value, "it has this size anyway");
    const at = match(context, "fontSize", value, []);
    const token =
      !at || !("token" in at)
        ? Infinity
        : at.look === "same"
          ? 0
          : Math.abs((at.look as { px: number }).px);
    const limit = nearOf("fontSize", mine);
    if (Math.abs(by) > limit || Math.abs(by) > token) return;
    return {
      ...nothing(layer, name, value, ""),
      ...{ to: "nothing", worth: String(bare.fontSize), look: { px: by } },
      note: `It is the size of the variant ${variantOf(layer)}.`,
    };
  };
  /** A padding with one value for the height and one for the width. */
  const bothPaddings = (layer: Layer, field: Property): Finding[] => {
    const { name } = field;
    const axes = axesOf(field.value!);
    if (!axes) return [];
    const others = layer.fields.filter(
      (f) =>
        /^padding/.test(plain(f.name)) && f !== field && isSet(layer, f.name),
    );
    const doubt = isSet(layer, "className")
      ? "a class of the element can win over a property"
      : others.length
        ? `there is also ${others[0].name}`
        : undefined;
    const spec = infoOf(layer.name)!.props.padding;
    const found = axes.map((v) => tokenOf(layer, "padding", spec, v));
    const exactly = found.map((t, i) =>
      t && "token" in t && t.look === "same" ? t.token : axes[i],
    );
    const nearly = found.map((t, i) => (t && "token" in t ? t.token : axes[i]));
    const at = ["paddingY", "paddingX"];
    const say = (values: readonly Scalar[]) =>
      at.map((p, i) => `${p}=${told(values[i])}`).join(" ");
    const commands = (values: readonly Scalar[]) => [
      ...at.map((p, i) => write(layer, p, values[i])),
      write(layer, name, undefined),
    ];
    const one = { layers: [layer.id], property: name };
    const has = told(field.value!);
    const by = found.map((t) =>
      t && "token" in t && t.look !== "same"
        ? (t.look as { px: number }).px
        : 0,
    );
    return [
      {
        ...{ kind: "property", ...one, has, to: say(exactly) },
        commands: commands(exactly),
        look: doubt ? { check: doubt } : "same",
      },
      ...(!doubt && by.some(Boolean)
        ? [
            {
              ...{ kind: "token" as const, ...one, has, to: say(nearly) },
              commands: commands(nearly),
              look: {
                px: by.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a)),
              },
            },
          ]
        : []),
    ];
  };

  for (const layer of layers) {
    const { id } = layer;
    const one = { layers: [id] };
    const nox = !!infoOf(layer.name) && !layer.html && !layer.local;
    const own = nox && !layer.external && !layer.fragment;
    const moves =
      own && isPrimitive(layer) ? properties[layer.name] : undefined;
    const declared = context.declared?.(layer) ?? [];
    let left = 0;
    for (const field of layer.fields) {
      if (!literal(field)) continue;
      const { name } = field;
      found.push(...conditionOf(layer, field, context));
      const value = field.value!;
      const inStyle = name.startsWith("style/");
      const member = plain(name);
      if (inStyle && always[layer.name]?.[member] === String(value)) {
        found.push(nothing(layer, name, value, `${layer.name} does it anyway`));
        continue;
      }
      if (own && inStyle && /^margin/.test(member) && isPrimitive(layer)) {
        if (value !== 0)
          found.push(overrideOf(layers, layer, { name: member, value }));
        left++;
        continue;
      }
      const target = inStyle ? moves?.[member] : undefined;
      if (
        target === "padding" ||
        (own && moves?.padding && name === "padding")
      ) {
        const both = bothPaddings(layer, field);
        if (both.length) {
          found.push(...both);
          continue;
        }
      }
      if (/^(color|fontSize|fontWeight|size|weight)$/.test(member)) {
        const bare = inherited(layer, field);
        if (bare) {
          found.push(bare);
          continue;
        }
      }
      const spec = target ? infoOf(layer.name)?.props[target] : undefined;
      const into = spec && translated(member, value);

      const said = declared.filter((d) => d.name === cssName(member)).at(-1);
      if (
        (inStyle || layer.html) &&
        said?.value === (typeof value === "number" ? `${value}px` : value)
      ) {
        found.push({
          ...{ kind: "class", ...one, property: name, has: told(value) },
          ...{
            to: "the class says it",
            commands: [write(layer, name, undefined)],
          },
          look: { check: "another rule can win over the class" },
        });
        continue;
      }
      if (
        target &&
        spec &&
        into !== undefined &&
        fieldOf(layer, target)?.locked === undefined &&
        valid(spec, into)
      ) {
        const clear = write(layer, name, undefined);
        // The property would only say again what applies without it.
        if (into === spec.default) {
          const said = isSet(layer, target);
          const doubt = isSet(layer, "className")
            ? "a class of the element can have another value"
            : isSet(layer, "below")
              ? "the rules for narrow widths would apply again"
              : undefined;
          found.push({
            ...nothing(layer, name, value, "it is the default", doubt),
            commands: said ? [write(layer, target, undefined), clear] : [clear],
          });
          continue;
        }
        const doubt = doubtOf(layers, layer, member, target, value);
        const token = tokenOf(layer, target, spec, into);
        const equal =
          token && "token" in token && token.look === "same"
            ? token.token
            : undefined;
        if (!token)
          countLoose(
            layer,
            name,
            spec.tokens,
            into,
            doubt ? undefined : (t) => [write(layer, target, t), clear],
          );
        found.push({
          ...{ kind: "property", ...one, property: name, has: told(value) },
          to: `${target}=${told(equal ?? into)}`,
          commands: [write(layer, target, equal ?? into), clear],
          look: doubt ? { check: doubt } : "same",
        });
        if (!doubt && token && "token" in token && token.look !== "same")
          found.push(
            tokenFinding(layer, target, into, token, (to) => [
              write(layer, target, to),
              clear,
            ]),
          );
        continue;
      }
      if (inStyle) left++;
      if (
        own &&
        !inStyle &&
        field.default !== undefined &&
        value === field.default &&
        !field.required
      ) {
        found.push(
          nothing(
            layer,
            name,
            value,
            "it is the default",
            unsaid.includes(name) && isSet(layer, "className")
              ? "a class of the element can have another value"
              : undefined,
          ),
        );
        continue;
      }
      const token = tokenOf(layer, name, field, value);
      if (token && "token" in token) {
        found.push(
          tokenFinding(layer, name, value, token, (to) => [
            write(layer, name, to),
          ]),
        );
        continue;
      }
      if (token) {
        found.push({
          ...{ kind: "token", ...one, property: name, has: told(value) },
          to: `one of ${token.equal.join(", ")}`,
          ...{ commands: [], look: "same" },
          note: "They look the same now. Their meaning decides.",
          either: token.equal.map((t) => ({
            to: told(t),
            commands: [write(layer, name, t)],
          })),
        });
        continue;
      }
      countLoose(layer, name, field.tokens, value, (t) => [
        write(layer, name, t),
      ]);
    }
    if (nox && !isPrimitive(layer) && !layer.fragment)
      restyled(layer, membersOf(layer));

    if (layer.external && layer.module === "@lesomnus/nox")
      restyled(layer, membersOf(layer));

    const child = own && onlyChild(source, layers, layer);
    if (child) {
      const around = parentOf(layers, id);
      // One at a time, or neither would know what the other one leaves.
      if (!around || !wrappers.has(around.id)) {
        wrappers.add(id);
        found.push({
          ...{ kind: "wrapper", ...one, property: "", has: `<${layer.name}>` },
          ...{ to: "only what is inside", commands: [{ type: "unwrap", id }] },
          look: wrapperLook(layers, layer, child),
        });
      }
    }
    const style = attributesOf(layer.opening).find((a) => a.name === "style");
    if (style?.text && (!moves || left)) {
      const text = style.text.replace(/,?\s+/g, " ");
      // With one member it is only a value.
      if (/^\{\s*\{.*:.*[,\s].*:/s.test(style.text))
        styles.set(text, [...(styles.get(text) ?? []), layer]);
    }
  }

  const repeated = (
    layers: readonly Layer[],
    property: string,
    has: string,
  ): Finding => ({
    ...{ kind: "repeat", layers: layers.map((l) => l.id), property, has },
    ...{ commands: [], look: { check: "it depends on what they become" } },
    note: `The same on ${layers.length} layers. It could be a token, a class or a component.`,
  });
  /** What the uses of a value could become, for all of them together. */
  const choicesOf = (uses: readonly Use[]) => {
    const [{ kind, value }] = uses;
    const near = sidesOf(context, kind, value);
    if (!near || uses.some((u) => !u.writes)) return;
    const choices = near.sides.map(
      ({ token, worth, px }): Choice => ({
        ...{ to: told(token), worth: String(worth), px },
        commands: uses.flatMap((u) => u.writes!(token)),
      }),
    );
    return { note: near.text, choices };
  };
  for (const uses of loose.values()) {
    const at = [...new Set(uses.map((u) => u.layer))];
    const choices = choicesOf(uses);
    if (at.length < REPEATED) {
      for (const use of uses) {
        const own = choicesOf([use]);
        if (own)
          found.push({
            ...{ kind: "token", layers: [use.layer.id], property: use.name },
            ...{ has: told(use.value), commands: [], ...own },
            look: { check: "it looks different with a token" },
          });
      }
      continue;
    }
    const names = [...new Set(uses.map((u) => plain(u.name)))].join(", ");
    const repeat = repeated(at, names, told(uses[0].value));
    found.push({
      ...repeat,
      ...(choices && {
        choices: choices.choices,
        note: `${choices.note} ${repeat.note}`,
      }),
    });
  }
  for (const [text, at] of styles)
    if (at.length > 1)
      found.push(repeated(at, "style", text.replace(/^\{\s*|\s*\}$/g, "")));
  for (const { name, start, end } of unusedIn(source, components)) {
    const layer = layers.find((l) => l.start >= start && l.end <= end);
    if (layer)
      found.push({
        ...{ kind: "unused", layers: [layer.id], property: "", has: name },
        ...{ commands: [], note: `${name} is no longer used.` },
        look: { check: "code somewhere still needs it" },
      });
  }
  tellTogether(found);
  const order = new Map(layers.map((l, i) => [l.id, i]));
  return found.sort(
    (a, b) => order.get(a.layers[0])! - order.get(b.layers[0])!,
  );
}
const cssName = (name: string) =>
  name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const isRaw = ({ color }: Context, kind: ThemeTokenKind, value: Scalar) =>
  kind === "color"
    ? typeof value === "string" &&
      !!(readColor(value) ?? (isNamed(value) ? color(value) : undefined))?.a
    : !!pixelsOf(value);
/** Whether a layer says something, by the names of its fields. */
const moreOf = (layer: Layer): Readonly<Record<string, boolean>> =>
  Object.fromEntries(layer.fields.map((f) => [f.name, isSet(layer, f.name)]));

/** Two values that differ now can become the same, which somebody may not want. */
function tellTogether(found: Finding[]) {
  const into = new Map<string, Set<string>>();
  // A gap and a padding are never next to each other to compare.
  const family = (name: string) => /^[a-z]+/.exec(plain(name))?.[0];
  const keyOf = ({ kind, look, to, worth, property }: Finding) =>
    kind === "token" && worth && typeof look === "object"
      ? `${"px" in look ? family(property) : "color"} ${to} ${worth}`
      : undefined;
  const rawOf = ({ look, has }: Finding) =>
    typeof look === "object" && "from" in look
      ? look.from
      : has.replace(/"/g, "");
  for (const finding of found) {
    const key = keyOf(finding);
    if (key) into.set(key, (into.get(key) ?? new Set()).add(rawOf(finding)));
  }
  for (const finding of found) {
    const others = [...(into.get(keyOf(finding) ?? "") ?? [])].filter(
      (raw) => raw !== rawOf(finding),
    );
    if (!others.length) continue;
    const more = `Also ${others.join(", ")} would be ${finding.to!.replace(/"/g, "")} then.`;
    finding.note = [finding.note, more].filter(Boolean).join(" ");
  }
}
function tokenFinding(
  layer: Layer,
  name: string,
  value: Scalar,
  { token, look, ties, as = String }: Extract<Match, { token: string }>,
  commandsFor: (value: string) => NodeCommand[],
): Finding {
  const raw =
    look === "same" && typeof value === "string" && /^#|^rgb/.test(value);
  const note = ties.length
    ? `${ties.map((t) => t.token).join(" and ")} ${ties.length > 1 ? "are" : "is"} as near.`
    : raw
      ? "It follows light and dark then."
      : undefined;
  const mine = pixelsOf(value);
  const worth =
    look === "same"
      ? mine === undefined
        ? undefined
        : String(mine)
      : "px" in look
        ? String(mine! + look.px)
        : "to" in look
          ? look.to
          : undefined;
  return {
    ...{ kind: "token", layers: [layer.id], property: name, has: told(value) },
    ...{ to: told(as(token)), ...(worth && { worth }), look },
    commands: commandsFor(as(token)),
    ...(note && { note }),
    ...(ties.length && {
      either: [{ token, worth }, ...ties]
        .map((t) => ({
          ...{ to: told(as(t.token)), commands: commandsFor(as(t.token)) },
          ...(t.worth && { worth: t.worth }),
        }))
        // From small to large. Colors have no such order.
        .sort((a, b) => Number(a.worth) - Number(b.worth) || 0),
    }),
  };
}

/** The text that tells a layer from others: its own, or the first one inside of it. */
export function textNear(layers: readonly Layer[], id: string): string {
  const at = layers.findIndex((l) => l.id === id);
  if (at < 0) return "";
  const textOf = (layer: Layer) =>
    String(fieldOf(layer, "content")?.value || layer.label || "");
  const inside = layers.slice(at, subtreeEnd(layers, at)).map(textOf);
  const first = inside.find(Boolean) ?? "";
  return inside[0] || !first ? first : `around “${first}”`;
}

/** The findings about some layers and what is inside of them. All of them without any layer. */
export function findingsIn<T extends { layers: readonly string[] }>(
  findings: readonly T[],
  layers: readonly Layer[],
  selection: readonly string[],
): readonly T[] {
  if (!selection.length) return findings;
  const inside = new Set(
    selection.flatMap((id) => {
      const at = layers.findIndex((l) => l.id === id);
      return at < 0
        ? []
        : layers.slice(at, subtreeEnd(layers, at)).map((l) => l.id);
    }),
  );
  return findings.filter((f) => f.layers.some((id) => inside.has(id)));
}
/** One command for each thing that several findings change. The last one counts. */
export function commandsOf(findings: readonly Finding[]): NodeCommand[] {
  const all = new Map<string, NodeCommand>();
  for (const command of findings.flatMap((f) => f.commands)) {
    const { id, name, path } = command as { id: string } & Partial<
      Extract<NodeCommand, { type: "set" }>
    >;
    all.set(JSON.stringify([id, name, path]), command);
  }
  return [...all.values()];
}
/** What the screen shows afterwards, in a few words. */
export function lookText({ look }: Pick<Finding, "look">) {
  if (look === "same") return "";
  if ("px" in look)
    return `${Math.abs(look.px)} px ${look.px > 0 ? "more" : "less"}`;
  return "from" in look ? `${look.from} → ${look.to}` : look.check;
}
