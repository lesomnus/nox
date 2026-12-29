import { borderSides } from "./shorthand";
import {
  themeTokens,
  type ThemeTokenKind,
} from "../../../../src/primitives/tokens";
import {
  expand,
  htmlInfo,
  infoOf,
  styleFields,
  type Layer,
  type Model,
  type Property,
  type Value,
  type WireLayer,
  type WireModel,
} from "../../../../tooling/catalog";
import { appInfo, appProject } from "./app";
import { partName } from "./parts";
import {
  readUtilities,
  sameStyle,
  splitClasses,
  unreadable,
  utilityProps,
  utilityChanges,
  type TailwindTheme,
} from "./tailwind";

/** Whether a layer is a component of Nox that takes the `className` and the `style` of HTML. */
export const isPrimitive = (layer: Layer | WireLayer) =>
  !(layer.html || layer.local || layer.external || layer.fragment) &&
  !!infoOf(layer.name)?.props.style;
/**
 * The members of a `style` object are edited like the properties of a component, under the same
 * names. An attribute of that name keeps it, such as the `width` of an image. A primitive has
 * properties for most of it, so what its `style` says is always told apart.
 */
const plainName = (layer: Layer, name: string) =>
  !layer.html || Object.hasOwn(htmlInfo(layer.name)?.props ?? {}, name)
    ? partName("style", name)
    : name;
/** What a layer calls a member of its `style`. */
export const plainStyle = plainName;
const styleNames: ReadonlySet<string> = new Set(Object.keys(styleFields));
/** What the primitives have no property for, and an editor offers anyway. */
const offers: Readonly<Record<string, readonly string[]>> = {
  Text: ["opacity", "lineHeight", "letterSpacing"],
  Image: ["border", "boxShadow", "opacity"],
  Icon: ["opacity"],
  Divider: ["opacity"],
  Spacer: [],
};
const offered = ({ name }: Layer) =>
  Object.hasOwn(offers, name) ? offers[name] : ["boxShadow", "opacity"];
/** The name of a property for a command, which can lead into `style`. */
export const sourceName = (layer: Layer | undefined, name: string) =>
  layer?.html &&
  styleNames.has(name) &&
  !Object.hasOwn(htmlInfo(layer.name)?.props ?? {}, name)
    ? partName("style", name)
    : name;

const corners = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"];
/** The styles that have tokens in the theme. In a `style` they are written as its variables. */
const themed: Readonly<Record<string, ThemeTokenKind>> = {
  ...{ color: "color", background: "color", backgroundColor: "color" },
  ...{ border: "color", borderColor: "color", borderRadius: "radius" },
  ...Object.fromEntries(corners.map((c) => [`border${c}Radius`, "radius"])),
  ...Object.fromEntries(borderSides.map((name) => [name, "color"])),
};
/** What is a width, a style and a color in one. */
const isLine = (name: string) =>
  name === "border" || borderSides.some((side) => side === name);
const tokenCss = (kind: ThemeTokenKind): Readonly<Record<string, string>> =>
  themeTokens[kind];
const plainOf = (name: string) => name.replace(/^style\//, "");
/**
 * Whether a `style` can use the variables of the theme. The CSS of Nox is always in the frame, but
 * an app has it only if it uses Nox, and a page would lose its colors without anybody noticing.
 */
const hasTheme = (layer: Layer) => !layer.html || !!layer.themed;
/** Whether a field is about a member of `style`, and not a property of the same name. */
const isStyle = (layer: Layer, name: string) =>
  (layer.html || isPrimitive(layer)) &&
  styleNames.has(plainOf(name)) &&
  plainName(layer, plainOf(name)) === name;
/** What a file says for a value in a field, which can be a token. */
export function toSource<V>(
  layer: Layer | undefined,
  name: string,
  value: V,
): V | string {
  const own = plainOf(name);
  if (typeof value !== "string" || !Object.hasOwn(themed, own)) return value;
  if (!layer || !hasTheme(layer)) return value;
  if (!isStyle(layer, name) || isUtility(layer, name)) return value;
  const tokens = tokenCss(themed[own]);
  if (!Object.hasOwn(tokens, value)) return value;
  return isLine(own) ? `1px solid ${tokens[value]}` : tokens[value];
}
/** The other way around, for people to read. */
export function fromSource<V>(
  layer: Layer | undefined,
  name: string,
  value: V,
): V | string {
  const own = plainOf(name);
  if (!layer || !Object.hasOwn(themed, own) || isLine(own)) return value;
  if (!hasTheme(layer)) return value;
  if (!isStyle(layer, name) || isUtility(layer, name)) return value;
  const css = typeof value === "number" ? `${value}px` : value;
  const tokens = tokenCss(themed[own]);
  return Object.keys(tokens).find((token) => tokens[token] === css) ?? value;
}

const fieldOf = (layer: Layer, name: string) =>
  layer.fields.find((f) => f.name === name);
/** The classes of an element whose style is said with utilities, or undefined. */
export function classesOf(layer: Layer | undefined) {
  if (!layer || layer.drawing || !appInfo().utilities) return;
  if (!layer.html && !isPrimitive(layer)) return;
  const field = fieldOf(layer, "className");
  // Code that chooses between classes would not survive.
  if (!field || (field.locked && !field.unlock) || field.kind !== "text")
    return;
  return splitClasses(String(field.value ?? ""));
}
/**
 * Whether a style of an element is written as a class. What `style` says stays there, and an
 * element with nothing but a `style` goes on that way.
 */
export function isUtility(layer: Layer | undefined, name: string) {
  const classes = classesOf(layer);
  if (!classes || !layer) return false;
  if (!utilityProps.has(plainOf(name)) || !isStyle(layer, name)) return false;
  const field = fieldOf(layer, name);
  if (!field || field.utility !== undefined) return !!field;
  const styled = (f: Property) =>
    isStyle(layer, f.name) &&
    f.utility === undefined &&
    (f.value !== undefined || f.locked !== undefined);
  if (styled(field) && !field.unlock) return false;
  if (field.value !== undefined) return false;
  return classes.length > 0 || !layer.fields.some(styled);
}
/** What gives some styles other values in the class list. */
export const utilitiesFor = (
  layer: Layer,
  values: Readonly<Record<string, Value | undefined>>,
) =>
  utilityChanges(
    classesOf(layer) ?? [],
    Object.fromEntries(
      Object.entries(values).map(([name, value]) => [plainOf(name), value]),
    ),
    appInfo().utilities!,
  );
/** Whether two lists have classes that say the same style, which only one of them can. */
export const clash = (one: readonly string[], other: readonly string[]) => {
  const { utilities } = appInfo();
  return !!utilities && sameStyle(one, other, utilities);
};

const names = new WeakMap<TailwindTheme, string[]>();
function namesOf(theme: TailwindTheme) {
  if (!names.has(theme)) names.set(theme, Object.keys(theme.colors));
  return names.get(theme)!;
}

/** Shows in the fields for styles what the classes say. */
export function liftUtilities(layer: Layer): Layer {
  const theme = appInfo().utilities;
  const list = fieldOf(layer, "className");
  const plain = layer.fields.some((f) => f.utility !== undefined)
    ? {
        ...layer,
        fields: layer.fields.map((f) =>
          f.utility === undefined
            ? f
            : {
                ...f,
                value: undefined,
                locked: list?.locked,
                unlock: list?.unlock,
                utility: undefined,
              },
        ),
      }
    : layer;
  const classes = classesOf(plain);
  if (!theme || !classes) return withTokens(plain);
  const uses = readUtilities(classes, theme);
  const fields = plain.fields.map((field): Property => {
    const name = plainOf(field.name);
    if (!utilityProps.has(name) || !isStyle(layer, field.name)) return field;
    const color = /color$/i.test(name) && {
      keywords: namesOf(theme),
      palette: theme.colors,
    };
    if (
      field.value !== undefined ||
      (field.locked !== undefined && !field.unlock)
    )
      return field;
    const use = uses.get(name);
    const other = unreadable(classes, name);
    if (use || other)
      return {
        ...field,
        ...color,
        value: other ? undefined : use!.value,
        utility: use?.utility ?? other,
        ...(other && { locked: other, unlock: undefined }),
      } as Property;
    return (
      isUtility(plain, field.name) ? { ...field, ...color } : field
    ) as Property;
  });
  return withTokens({ ...plain, fields });
}
/** Offers the tokens of the theme for what is said with `style`, by their names. */
function withTokens(layer: Layer): Layer {
  if (!hasTheme(layer)) return layer;
  const fields = layer.fields.map((field): Property => {
    const kind = themed[plainOf(field.name)];
    if (!kind || !isStyle(layer, field.name)) return field;
    const tokens = isUtility(layer, field.name) ? undefined : kind;
    const value = fromSource(layer, field.name, field.value);
    return field.tokens === tokens && field.value === value
      ? field
      : ({ ...field, tokens, value } as Property);
  });
  return { ...layer, fields };
}

function lift(layer: Layer): Layer {
  const own = layer.html || isPrimitive(layer);
  const style = own && layer.fields.find((f) => f.name === "style");
  // Code decides about all of it.
  if (!style || (style.locked && !style.unlock)) return layer;
  const { parts = [], locked, unlock } = style;
  const shared = locked ? { locked, unlock } : undefined;
  const usual = layer.html ? undefined : offered(layer);
  const fields = Object.entries(styleFields).flatMap(([own, spec]) => {
    const part = parts.find((p) => p.name === own);
    if (!part && usual && !usual.includes(own)) return [];
    const field = {
      ...shared,
      ...(part?.locked && { unlock: undefined }),
      ...spec,
      ...part,
      name: plainName(layer, own),
    } as Property;
    return [field];
  });
  const others = parts.flatMap((part, index): Property[] =>
    part.name !== undefined && styleNames.has(part.name)
      ? []
      : [
          {
            kind: "text",
            name: partName("style", part.name ?? index),
            locked: part.locked ?? String(part.value),
            line: part.line,
          },
        ],
  );
  return {
    ...layer,
    fields: [...layer.fields.filter((f) => f !== style), ...fields, ...others],
  };
}

/** Whether a file uses Nox, so that its elements can use the variables of the theme. */
export const usesTheme = (layers: readonly WireLayer[]) =>
  layers.some(isPrimitive);
/**
 * What an engine sent, the way the inspector and the canvas use it. `themed` is about the file, if
 * `model` has only some of its layers.
 */
export function readModel(
  model: WireModel,
  source: string,
  themed = usesTheme(model.layers),
): Model {
  const all = expand(model, source, {
    lockParts: false,
    project: appProject(),
  });
  const isLifted = (l: Layer) => l.html || isPrimitive(l);
  return all.layers.some(isLifted)
    ? {
        ...all,
        layers: all.layers.map((l) =>
          isLifted(l)
            ? liftUtilities(lift(themed && l.html ? { ...l, themed } : l))
            : l,
        ),
      }
    : all;
}
