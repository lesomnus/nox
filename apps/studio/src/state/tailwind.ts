import type { Value } from "../../../../tooling/catalog";
import { changeClasses, type ClassChange } from "../source/classes";

/** What the utilities of a project stand for. Lengths are pixels. */
export type TailwindTheme = {
  /** In front of every utility, such as `tw:`. */
  prefix?: string;
  /** One step of a scale without an end, as in `p-13`. */
  step?: number;
  spacing: Readonly<Record<string, number>>;
  /** Names for widths alone, such as `md` in `max-w-md`. */
  sizes: Readonly<Record<string, number>>;
  colors: Readonly<Record<string, string>>;
  text: Readonly<Record<string, number>>;
  weights: Readonly<Record<string, number>>;
  /** `DEFAULT` is the one without a name. */
  radius: Readonly<Record<string, number>>;
  /** The CSS of each shadow. */
  shadows?: Readonly<Record<string, string>>;
  /** Line heights, where a number is a multiple of the font size. */
  leading?: Readonly<Record<string, Value>>;
  tracking?: Readonly<Record<string, Value>>;
};
type Values = Readonly<Record<string, Value | undefined>>;

const sides = ["Top", "Right", "Bottom", "Left"] as const;
/** The styles that a utility such as `px` sets, from the least to the most specific. */
const spaced: Record<string, readonly string[]> = {
  p: ["padding"],
  px: ["paddingLeft", "paddingRight"],
  py: ["paddingTop", "paddingBottom"],
  m: ["margin"],
  mx: ["marginLeft", "marginRight"],
  my: ["marginTop", "marginBottom"],
  ...Object.fromEntries(
    sides.flatMap((side) => [
      ["p" + side[0].toLowerCase(), ["padding" + side]],
      ["m" + side[0].toLowerCase(), ["margin" + side]],
    ]),
  ),
  gap: ["gap"],
  "gap-x": ["columnGap"],
  "gap-y": ["rowGap"],
  size: ["width", "height"],
  w: ["width"],
  h: ["height"],
  "min-w": ["minWidth"],
  "max-w": ["maxWidth"],
  "min-h": ["minHeight"],
  "max-h": ["maxHeight"],
  inset: ["top", "right", "bottom", "left"],
  "inset-x": ["left", "right"],
  "inset-y": ["top", "bottom"],
  top: ["top"],
  right: ["right"],
  bottom: ["bottom"],
  left: ["left"],
};
const [topLeft, topRight, bottomRight, bottomLeft] = [
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderBottomRightRadius",
  "borderBottomLeftRadius",
];
const rounded: Record<string, readonly string[]> = {
  "": ["borderRadius"],
  t: [topLeft, topRight],
  r: [topRight, bottomRight],
  b: [bottomRight, bottomLeft],
  l: [topLeft, bottomLeft],
  tl: [topLeft],
  tr: [topRight],
  br: [bottomRight],
  bl: [bottomLeft],
};
const cornerOf = new Map(
  Object.entries(rounded).flatMap(([name, props]) =>
    props.length === 1
      ? [[props[0], name ? `rounded-${name}` : "rounded"]]
      : [],
  ),
);
const utilityOf = new Map(
  Object.entries(spaced).flatMap(([name, props]) =>
    props.length === 1 ? [[props[0], name]] : [],
  ),
);
const signed = /^(m|inset|top|right|bottom|left)/;
const sized = /^(size|w|h|(min|max)-[wh])$/;
const sizes: Record<string, string> = {
  full: "100%",
  auto: "auto",
  fit: "fit-content",
  min: "min-content",
  max: "max-content",
};

/** The words of a style, with the first one for a value that has several. */
const words: Record<string, Record<string, string>> = {
  display: Object.fromEntries([
    ...["block", "flex", "grid", "inline", "inline-block", "inline-flex"].map(
      (name) => [name, name],
    ),
    ["hidden", "none"],
  ]),
  flexDirection: {
    "flex-row": "row",
    "flex-col": "column",
    "flex-row-reverse": "row-reverse",
    "flex-col-reverse": "column-reverse",
  },
  flexWrap: { "flex-wrap": "wrap", "flex-nowrap": "nowrap" },
  alignItems: {
    "items-start": "start",
    "items-center": "center",
    "items-end": "end",
    "items-baseline": "baseline",
    "items-stretch": "stretch",
  },
  justifyContent: {
    "justify-start": "start",
    "justify-center": "center",
    "justify-end": "end",
    "justify-between": "space-between",
    "justify-around": "space-around",
    "justify-evenly": "space-evenly",
  },
  textAlign: Object.fromEntries(
    ["left", "center", "right", "justify", "start", "end"].map((name) => [
      "text-" + name,
      name,
    ]),
  ),
  borderStyle: Object.fromEntries(
    ["solid", "dashed", "dotted", "double", "none"].map((name) => [
      "border-" + name,
      name,
    ]),
  ),
  position: Object.fromEntries(
    ["static", "relative", "absolute", "fixed", "sticky"].map((n) => [n, n]),
  ),
};
const wordOf = new Map(
  Object.entries(words).flatMap(([prop, all]) =>
    Object.entries(all).map(([name, value]) => [name, [prop, value]] as const),
  ),
);
const colored: Record<string, string> = {
  text: "color",
  bg: "backgroundColor",
  border: "borderColor",
};
const colorUtility = new Map(
  Object.entries(colored).map(([name, prop]) => [prop, name]),
);
/** The styles that classes can say. */
export const utilityProps: ReadonlySet<string> = new Set([
  ...Object.keys(words),
  ...utilityOf.keys(),
  ...Object.values(colored),
  ...cornerOf.keys(),
  ...["fontSize", "fontWeight", "borderWidth", "opacity", "boxShadow"],
  ...["lineHeight", "letterSpacing"],
]);
/** The CSS of a color of the theme, also with an opacity as in `white/50`. */
export function paletteColor(
  colors: TailwindTheme["colors"] | undefined,
  text: string,
) {
  if (!colors) return;
  const plain = own(colors, text);
  if (plain !== undefined) return plain;
  const [, name, percent] = /^(.+)\/(\d+(?:\.\d+)?)$/.exec(text) ?? [];
  const color = name && own(colors, name);
  return color
    ? `color-mix(in srgb, ${color} ${percent}%, transparent)`
    : undefined;
}

/** The names of widths that a utility takes. */
const sizesFor = (utility: string, theme: TailwindTheme) =>
  sized.test(utility) ? theme.sizes : {};

const own = <T>(map: Readonly<Record<string, T>>, name: string) =>
  Object.hasOwn(map, name) ? map[name] : undefined;
const keyOf = <T>(map: Readonly<Record<string, T>>, value: T) =>
  Object.keys(map).find((name) => map[name] === value);

const inBrackets = (text: string) => /^\[(.+)\]$/.exec(text)?.[1];
/** `[13px]` as the number 13, and other lengths as they are. */
function lengthIn(text: string): Value | undefined {
  const given = inBrackets(text)?.replaceAll("_", " ");
  if (!given || /^(--|var\(|theme\()/.test(given)) return;
  const pixels = /^(-?[\d.]+)px$/.exec(given);
  if (pixels) return Number(pixels[1]);
  return given === "0" ? 0 : given;
}
function stepsIn(theme: TailwindTheme, name: string) {
  const known = own(theme.spacing, name);
  if (known !== undefined) return known;
  if (theme.step === undefined || !/^\d+(\.(25|5|75))?$/.test(name)) return;
  return Number(name) * theme.step;
}

type Meaning = { styles: Record<string, Value>; rank: number };
/** What one utility does, if this module knows it. A variant says it for some cases only. */
function meaningOf(utility: string, theme: TailwindTheme): Meaning | undefined {
  const word = wordOf.get(utility);
  if (word) return { styles: { [word[0]]: word[1] }, rank: 0 };
  const negative = utility.startsWith("-");
  const text = negative ? utility.slice(1) : utility;
  // The longest name first, because `min-w` is no `min`.
  const at = [...text.matchAll(/-/g)].map(({ index }) => index).reverse();
  for (const index of at) {
    const name = text.slice(0, index);
    const rest = text.slice(index + 1);
    const props = own(spaced, name);
    if (props) {
      if (negative && !signed.test(name)) return;
      const fraction = /^(\d+)\/(\d+)$/.exec(rest);
      const value =
        stepsIn(theme, rest) ??
        (rest === "px" ? 1 : undefined) ??
        own(sizesFor(name, theme), rest) ??
        (sized.test(name) || (signed.test(name) && rest === "auto")
          ? own(sizes, rest)
          : undefined) ??
        (fraction
          ? `${+((Number(fraction[1]) / Number(fraction[2])) * 100).toFixed(4)}%`
          : lengthIn(rest));
      if (value === undefined || (negative && typeof value !== "number"))
        return;
      const amount = negative && value ? -(value as number) : value;
      return {
        styles: Object.fromEntries(props.map((prop) => [prop, amount])),
        // One side wins over an axis, and that over all of them.
        rank: 4 - props.length,
      };
    }
    const color = own(colored, name);
    if (color) {
      const size = own(theme.text, rest);
      if (name === "text" && size !== undefined)
        return { styles: { fontSize: size }, rank: 0 };
      if (paletteColor(theme.colors, rest) !== undefined)
        return { styles: { [color]: rest }, rank: 0 };
      if (name === "border" && /^\d+$/.test(rest))
        return { styles: { borderWidth: Number(rest) }, rank: 0 };
      const given = lengthIn(rest);
      if (given === undefined) return;
      const isLength =
        typeof given === "number" || /^[\d.]+[a-z%]+$/.test(given as string);
      if (isLength && name === "bg") return;
      const length = name === "border" ? "borderWidth" : "fontSize";
      return { styles: { [isLength ? length : color]: given }, rank: 0 };
    }
    if (name === "font") {
      const value = own(theme.weights, rest) ?? Number(inBrackets(rest));
      return value ? { styles: { fontWeight: value }, rank: 0 } : undefined;
    }
    const [, corners] = /^rounded(?:-([trbl]{1,2}))?$/.exec(name) ?? [];
    if (name === "rounded" || (corners && own(rounded, corners))) {
      const value =
        own(theme.radius, rest) ??
        { none: 0, full: 9999 }[rest] ??
        lengthIn(rest);
      if (value !== undefined) return round(corners, value);
    }
    if (name === "shadow") {
      const value =
        rest === "none" || own(theme.shadows ?? {}, rest) !== undefined
          ? rest
          : lengthIn(rest);
      // `shadow-red-500` is a color, which this module does not read.
      return typeof value === "string"
        ? { styles: { boxShadow: value }, rank: 0 }
        : undefined;
    }
    if (name === "leading" || name === "tracking") {
      const prop = name === "leading" ? "lineHeight" : "letterSpacing";
      const steps = name === "leading" ? stepsIn(theme, rest) : undefined;
      const given = inBrackets(rest);
      const value =
        own(theme[name] ?? {}, rest) ??
        (steps === undefined ? undefined : `${steps}px`) ??
        (given && /^[\d.]+$/.test(given) ? Number(given) : given);
      return value === undefined
        ? undefined
        : { styles: { [prop]: value }, rank: 0 };
    }
    if (name === "opacity") {
      const value = /^\d+$/.test(rest)
        ? Number(rest) / 100
        : Number(inBrackets(rest));
      return Number.isNaN(value)
        ? undefined
        : { styles: { opacity: value }, rank: 0 };
    }
  }
  if (utility === "border") return { styles: { borderWidth: 1 }, rank: 0 };
  if (utility === "shadow" && own(theme.shadows ?? {}, "DEFAULT"))
    return { styles: { boxShadow: "DEFAULT" }, rank: 0 };
  const plain = own(theme.radius, "DEFAULT");
  const [match, corners] = /^rounded(?:-([trbl]{1,2}))?$/.exec(utility) ?? [];
  if (match && plain !== undefined) return round(corners, plain);
}
/** A radius for all corners, or some of them, which win. */
function round(corners = "", value: Value): Meaning | undefined {
  const props = own(rounded, corners);
  return (
    props && {
      styles: Object.fromEntries(props.map((prop) => [prop, value])),
      rank: corners.length,
    }
  );
}

export const splitClasses = (text: string) => text.split(/\s+/).filter(Boolean);
/** The part after the prefix, or undefined for a class with a variant or of another origin. */
function utilityIn(name: string, { prefix = "" }: TailwindTheme) {
  if (!name.startsWith(prefix)) return;
  const utility = name.slice(prefix.length);
  return isVariant(utility) || /^!|!$/.test(utility) ? undefined : utility;
}
/** Whether a class counts only in some cases, such as `md:p-4` or `hover:underline`. */
export const isVariant = (name: string, prefix = "") => {
  const plain =
    prefix && name.startsWith(prefix) ? name.slice(prefix.length) : name;
  return plain.replace(/\[[^\]]*\]/g, "").includes(":");
};

export type Uses = Map<string, { value: Value; utility: string }>;
/** What the classes of an element say about its style, whatever the width or the state is. */
export function readUtilities(
  classes: readonly string[],
  theme: TailwindTheme,
): Uses {
  const found = classes.flatMap((name) => {
    const utility = utilityIn(name, theme);
    const meaning = utility && meaningOf(utility, theme);
    return meaning ? [{ name, ...meaning }] : [];
  });
  const uses: Uses = new Map();
  for (const { name, styles } of found.sort((a, b) => a.rank - b.rank))
    for (const [prop, value] of Object.entries(styles))
      uses.set(prop, { value, utility: name });
  return uses;
}
/** The classes that say something about a style which this module does not read. */
export function unreadable(classes: readonly string[], prop: string) {
  if (prop !== "borderWidth") return;
  const found = classes.filter((name) =>
    /^(\w+[-:])?border-[xytrblse](-|$)/.test(name),
  );
  return found.length ? found.join(" ") : undefined;
}

const bracketed = (value: Value) =>
  `[${typeof value === "number" ? `${value}px` : String(value).trim().replace(/\s+/g, "_")}]`;

/** The utility for a value: the one of the theme, or else one with the value in brackets. */
export function utilityFor(prop: string, value: Value, theme: TailwindTheme) {
  const add = (utility: string) => (theme.prefix ?? "") + utility;
  if (Object.hasOwn(words, prop)) {
    const wanted = String(value).replace(/^flex-(start|end)$/, "$1");
    const word = keyOf(words[prop], wanted);
    return word && add(word);
  }
  const spacing = utilityOf.get(prop);
  if (spacing) {
    const minus = typeof value === "number" && value < 0 ? "-" : "";
    const size = minus ? -(value as number) : value;
    const steps = typeof size === "number" && theme.step && size / theme.step;
    const known =
      typeof size === "number"
        ? (keyOf(theme.spacing, size) ??
          (steps !== undefined &&
          steps !== false &&
          Number.isInteger(steps < 4 ? steps * 2 : steps)
            ? String(steps)
            : undefined) ??
          keyOf(sizesFor(spacing, theme), size))
        : sized.test(spacing) || size === "auto"
          ? keyOf(sizes, String(size))
          : undefined;
    return add(`${minus}${spacing}-${known ?? bracketed(size)}`);
  }
  const color = colorUtility.get(prop);
  if (color) {
    const text = String(value);
    const known =
      paletteColor(theme.colors, text) === undefined
        ? keyOf(theme.colors, text)
        : text;
    return add(`${color}-${known ?? bracketed(text)}`);
  }
  if (prop === "borderWidth") {
    if (value === 1) return add("border");
    return add(
      Number.isInteger(value)
        ? `border-${value}`
        : `border-${bracketed(value)}`,
    );
  }
  if (prop === "boxShadow") {
    const text = String(value);
    const known =
      text === "none" || own(theme.shadows ?? {}, text) !== undefined
        ? text
        : keyOf(theme.shadows ?? {}, text);
    if (known === "DEFAULT") return add("shadow");
    return add(`shadow-${known ?? bracketed(text)}`);
  }
  if (prop === "lineHeight" || prop === "letterSpacing") {
    const leading = prop === "lineHeight";
    const name = leading ? "leading" : "tracking";
    const known = keyOf(theme[name] ?? {}, value);
    if (known) return add(`${name}-${known}`);
    const pixels = leading && /^([\d.]+)px$/.exec(String(value));
    const steps = pixels && theme.step && Number(pixels[1]) / theme.step;
    if (steps && Number.isInteger(steps)) return add(`${name}-${steps}`);
    return add(
      `${name}-${leading && typeof value === "number" ? `[${value}]` : bracketed(value)}`,
    );
  }
  const scales: Record<string, [string, TailwindTheme["text"]]> = {
    fontSize: ["text", theme.text],
    fontWeight: ["font", theme.weights],
  };
  const corner = cornerOf.get(prop);
  if (corner) scales[prop] = [corner, { none: 0, full: 9999, ...theme.radius }];
  const [name, scale] = scales[prop] ?? [];
  if (name && scale) {
    const words: Record<string, number> = { normal: 400, bold: 700 };
    const amount =
      prop === "fontWeight" ? (words[value as string] ?? value) : value;
    const known = keyOf(scale, amount as number);
    if (known === "DEFAULT") return add(name);
    if (known) return add(`${name}-${known}`);
    return add(
      `${name}-${prop === "fontWeight" ? `[${amount}]` : bracketed(amount)}`,
    );
  }
  if (prop === "opacity") {
    const percent = Math.round(Number(value) * 1e4) / 100;
    return add(
      Number.isInteger(percent) ? `opacity-${percent}` : `opacity-[${value}]`,
    );
  }
}

/**
 * What gives a class list other values, one change after the other. A utility for the same style is
 * replaced where it is. One that also sets another side stays as it is if the new one wins over it,
 * and is taken apart otherwise.
 */
export function utilityChanges(
  classes: readonly string[],
  values: Values,
  theme: TailwindTheme,
): ClassChange[] {
  let now = classes;
  const changes: ClassChange[] = [];
  const change = (next: ClassChange) => {
    changes.push(next);
    now = changeClasses(now, next);
  };
  for (const [prop, value] of Object.entries(values)) {
    const wanted =
      value === undefined ? undefined : utilityFor(prop, value, theme);
    if (value !== undefined && !wanted) continue;
    /** Those that say nothing else. */
    const alone: string[] = [];
    for (const name of new Set(now)) {
      const utility = utilityIn(name, theme);
      const styles = utility && meaningOf(utility, theme)?.styles;
      if (!styles || !Object.hasOwn(styles, prop)) continue;
      const others = Object.entries(styles).filter(([other]) => other !== prop);
      if (!others.length) alone.push(name);
      else if (!wanted)
        change({
          remove: [name],
          add: others.flatMap(
            ([other, amount]) => utilityFor(other, amount, theme) ?? [],
          ),
        });
    }
    if (wanted || alone.length)
      change({
        ...(wanted && { add: [wanted] }),
        ...(alone.length && { remove: alone }),
      });
  }
  return changes;
}
/** Another value in a class for some widths, such as `md:p-10` for `md:p-8`, if it says nothing else. */
export function variantChange(
  name: string,
  prop: string,
  value: Value,
  theme: TailwindTheme,
): ClassChange | undefined {
  const { prefix = "" } = theme;
  const [, variant, utility] =
    /^((?:\[[^\]]*\]|[^[\]])*:)([^:]*(?:\[[^\]]*\])?)$/.exec(
      name.startsWith(prefix) ? name.slice(prefix.length) : "",
    ) ?? [];
  if (!variant) return;
  const { styles } = meaningOf(utility, theme) ?? {};
  const wanted = utilityFor(prop, value, theme);
  if (!wanted || !styles || Object.keys(styles).join() !== prop) return;
  const add = prefix + variant + wanted.slice(prefix.length);
  return { remove: [name], add: [add] };
}
/** The class list with other values. */
export const writeUtilities = (
  classes: readonly string[],
  values: Values,
  theme: TailwindTheme,
) => utilityChanges(classes, values, theme).reduce(changeClasses, [...classes]);
/** Whether some classes of two lists set the same style. */
export function sameStyle(
  one: readonly string[],
  other: readonly string[],
  theme: TailwindTheme,
) {
  const [a, b] = [one, other].map((names) => readUtilities(names, theme));
  return [...a.keys()].some((prop) => b.has(prop));
}

/** The lengths to snap to. */
export function stepsOf(theme: TailwindTheme) {
  const { step } = theme;
  const named = Object.entries(theme.spacing);
  const counted = step
    ? [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]
        .concat(Array.from({ length: 93 }, (_, i) => i + 4))
        .map((n): [string, number] => [String(n), n * step])
    : [];
  return [...counted, ...named].map(([name, px]) => ({ name, px }));
}
/** The styles that come from some of the classes, with the CSS of the colors. */
export function stylesOf(
  classes: readonly string[],
  theme: TailwindTheme,
  counts: (name: string) => boolean,
): { name: string; value: Value; utility: string }[] {
  return [...readUtilities(classes, theme)].flatMap(
    ([name, { value, utility }]) =>
      counts(utility)
        ? [
            {
              name,
              value:
                (name === "boxShadow"
                  ? own(theme.shadows ?? {}, String(value))
                  : paletteColor(theme.colors, String(value))) ?? value,
              utility,
            },
          ]
        : [],
  );
}
