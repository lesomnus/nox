import type { Layer } from "../../../../tooling/catalog";
import type { Condition, Conditional } from "../frame/protocol";
import { isPrimitive, isUtility, sourceName } from "./html";
import { hex, readColor } from "./tidy";

/*
 * What a style sheet gives an element only under a condition, such as `md:p-8`, a rule in `@media`
 * or one for `:hover`. A `style` and the properties of Nox win over all of them, and nothing on the
 * canvas shows that where the condition does not hold.
 */

const sides = ["Top", "Right", "Bottom", "Left"];
const around = (name: string) => sides.map((side) => `${name}${side}`);
/** The styles that a field is about, where its name is not that of one. */
const parts: Readonly<Record<string, readonly string[]>> = {
  padding: around("padding"),
  paddingX: ["paddingLeft", "paddingRight"],
  paddingY: ["paddingTop", "paddingBottom"],
  margin: around("margin"),
  inset: ["top", "right", "bottom", "left"],
  gap: ["rowGap", "columnGap"],
  borderRadius: ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map(
    (corner) => `border${corner}Radius`,
  ),
  background: ["backgroundColor"],
  border: ["borderTopWidth", "borderTopStyle", "borderTopColor"],
  borderTop: ["borderTopWidth", "borderTopStyle", "borderTopColor"],
  ...Object.fromEntries(
    ["borderRight", "borderBottom", "borderLeft"].map((side) => [
      side,
      [`${side}Width`, `${side}Style`, `${side}Color`],
    ]),
  ),
  borderWidth: ["borderTopWidth"],
  borderStyle: ["borderTopStyle"],
  borderColor: ["borderTopColor"],
  overflow: ["overflowX"],
};
/** What the primitives call it otherwise. */
const own: Readonly<Record<string, string>> = {
  ...{ radius: "borderRadius", wrap: "flexWrap", direction: "flexDirection" },
  ...{ align: "alignItems", justify: "justifyContent", gutter: "paddingX" },
  ...{ grow: "flexGrow", shrink: "flexShrink" },
};
const ofText: Readonly<Record<string, string>> = {
  ...{ size: "fontSize", weight: "fontWeight", align: "textAlign" },
};
/** The name in a `style` of what a field says, or nothing if it is no style. */
export function styleOf(layer: Layer, name: string): string | undefined {
  const [base] = name.split(":");
  if (/^style\/[a-zA-Z]+$/.test(base)) return base.slice("style/".length);
  if (base.includes("/")) return;
  if (layer.html)
    return isUtility(layer, base) || sourceName(layer, base) !== base
      ? base
      : undefined;
  if (!isPrimitive(layer)) return;
  const names = layer.name === "Text" ? { ...own, ...ofText } : own;
  return Object.hasOwn(names, base) ? names[base] : base;
}
export const partsOf = (style: string) =>
  Object.hasOwn(parts, style) ? parts[style] : [style];

/** The styles that a field is about, or none if it is about something else. */
export function partsOfField(layer: Layer, name: string) {
  const style = styleOf(layer, name);
  return style ? partsOf(style) : [];
}

const widths: Readonly<
  Record<Extract<Condition, { is: "width" }>["than"], (px: string) => string>
> = {
  ">=": (px) => `from ${px} up`,
  ">": (px) => `above ${px}`,
  "<=": (px) => `up to ${px}`,
  "<": (px) => `below ${px}`,
};
const stateWords: Readonly<Record<string, string>> = {
  ...{ hover: "on hover", focus: "with the focus", active: "while pressed" },
};
function oneInWords(condition: Condition): string {
  switch (condition.is) {
    case "width":
      return (
        widths[condition.than](`${condition.width}px`) +
        (condition.of ? " of the container around it" : "")
      );
    case "state": {
      const words =
        stateWords[condition.name] ??
        `while ${condition.name.replace(/-/g, " ")}`;
      return condition.not ? `except ${words}` : words;
    }
    case "theme":
      return `in ${condition.name}`;
    case "print":
      return "when printed";
    case "query":
      // Its text is code, which nobody has to read here.
      return condition.of
        ? "where a container query applies"
        : "where a media query applies";
  }
}
export const inWords = (when: readonly Condition[]) =>
  when.map(oneInWords).join(" and ");

/** Everywhere else than where one of these holds. */
export function otherwise(all: readonly (readonly Condition[])[]): string {
  const single = all.every((when) => when.length === 1)
    ? all.map(([one]) => one)
    : [];
  const sizes = single.filter((c) => c.is === "width");
  const [first] = sizes;
  if (
    first &&
    sizes.length === all.length &&
    sizes.every((c) => c.than[0] === first.than[0] && c.of === first.of)
  ) {
    const up = first.than[0] === ">";
    // The one that begins to hold first.
    const edge = sizes.reduce((a, b) =>
      (up ? b.width < a.width : b.width > a.width) ? b : a,
    );
    const than = ({ ">=": "<", ">": "<=", "<=": ">", "<": ">=" } as const)[
      edge.than
    ];
    return `Only ${oneInWords({ ...edge, than })}`;
  }
  const texts = new Set(all.map(inWords));
  return texts.size === 1
    ? `Except ${[...texts][0].replace(/^except /, "not ")}`
    : "Except under these conditions";
}

export type Note = {
  /** What it comes to there, for people to read. */
  value: string;
  /** Such as `from 768px up`. */
  when: string;
  by: string;
  /** What the file says for the element wins, so the rule does nothing. */
  beaten: boolean;
  applies: boolean;
  rule: Conditional;
};
const shortly = (css: string) => {
  const color = readColor(css);
  const text = color ? hex(color) : css;
  return text.length > 28 ? "another value" : text;
};
/** What the rules say about a field of a layer, one note for each condition. */
export function notesFor(
  rules: readonly Conditional[],
  layer: Layer,
  names: readonly string[],
  nameOf: (rule: Conditional) => string = (rule) => rule.by,
): Note[] {
  const all = [...new Set(names.flatMap((name) => partsOfField(layer, name)))];
  /** Under the same conditions only the last one counts. */
  const last = new Map<string, Conditional>();
  for (const rule of rules)
    for (const part of all)
      if (Object.hasOwn(rule.styles, part))
        last.set(`${JSON.stringify(rule.when)} ${part}`, rule);
  return rules.flatMap((rule): Note[] => {
    const said = all.filter(
      (part) => last.get(`${JSON.stringify(rule.when)} ${part}`) === rule,
    );
    if (!said.length) return [];
    const values = [...new Set(said.map((part) => shortly(rule.styles[part])))];
    const some =
      said.length < all.length && said.every((p) => /^(padding|margin)/.test(p))
        ? ` ${said.map((p) => p.replace(/^[a-z]+/, "").toLowerCase()).join(" and ")}`
        : "";
    const beaten = said.some((part) => rule.beaten?.includes(part));
    return [
      {
        value: values.join(" ") + some,
        when: inWords(rule.when),
        by: nameOf(rule),
        ...{ beaten, applies: !!rule.applies, rule },
      },
    ];
  });
}
/** Such as `Also 32px from 768px up, by md:p-8`. */
export const noteText = ({ value, when, by, beaten, applies }: Note) =>
  beaten
    ? `Overrides ${value} ${when}, by ${by}`
    : applies
      ? `${value} only ${when}, by ${by}`
      : `Also ${value} ${when}, by ${by}`;

/** The class as the file has it. A CSS Module gives it another name on the page. */
export function classIn(
  rule: Conditional,
  classes: readonly { path: string; name: string }[],
) {
  if (!rule.isClass) return;
  const from = classes.filter(({ path }) =>
    rule.sheet?.split("?")[0].endsWith(`/${path}`),
  );
  return (
    from.find((c) => c.name === rule.by) ??
    from
      .filter(({ name }) =>
        new RegExp(`(^|_)${name.replace(/[$]/g, "\\$&")}(_|$)`).test(rule.by),
      )
      .sort((a, b) => b.name.length - a.name.length)[0]
  );
}

/** What to call a rule. */
export function nameIn(
  rule: Conditional,
  classes: readonly { path: string; name: string }[],
) {
  const own = classIn(rule, classes);
  return own ? `.${own.name}` : rule.by;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const isText = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 400;
const isCondition = (value: unknown) =>
  isObject(value) &&
  (value.is === "width"
    ? Object.hasOwn(widths, String(value.than)) &&
      Number.isFinite(value.width) &&
      (value.of === undefined || value.of === "container")
    : value.is === "state"
      ? isText(value.name)
      : value.is === "theme"
        ? value.name === "dark" || value.name === "light"
        : value.is === "query"
          ? isText(value.text) &&
            (value.of === undefined || value.of === "container")
          : value.is === "print");
const isConditional = (value: unknown): value is Conditional =>
  isObject(value) &&
  isText(value.by) &&
  (value.sheet === undefined || typeof value.sheet === "string") &&
  Array.isArray(value.when) &&
  value.when.length > 0 &&
  value.when.length < 20 &&
  value.when.every(isCondition) &&
  isObject(value.styles) &&
  Object.values(value.styles).every(isText) &&
  (value.beaten === undefined ||
    (Array.isArray(value.beaten) && value.beaten.every(isText)));
/** What a frame said, without what is no rule. The code of the screen could have sent it. */
export const readConditional = (given: unknown): readonly Conditional[] =>
  Array.isArray(given) ? given.slice(0, 50).filter(isConditional) : none;
const none: readonly Conditional[] = [];
