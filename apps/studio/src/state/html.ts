import {
  expand,
  htmlInfo,
  styleFields,
  type Layer,
  type Model,
  type Property,
  type Value,
  type WireModel,
} from "../../../../tooling/catalog";
import { appInfo, appProject } from "./app";
import { partName } from "./parts";
import {
  readUtilities,
  splitClasses,
  unreadable,
  utilityProps,
  writeUtilities,
  type TailwindTheme,
} from "./tailwind";

/**
 * The members of a `style` object are edited like the properties of a component, under the same
 * names. An attribute of that name keeps it, such as the `width` of an image.
 */
const plainName = (tag: string, name: string) =>
  Object.hasOwn(htmlInfo(tag)?.props ?? {}, name)
    ? partName("style", name)
    : name;
const styleNames: ReadonlySet<string> = new Set(Object.keys(styleFields));
/** The name of a property for a command, which can lead into `style`. */
export const sourceName = (layer: Layer | undefined, name: string) =>
  layer?.html &&
  styleNames.has(name) &&
  !Object.hasOwn(htmlInfo(layer.name)?.props ?? {}, name)
    ? partName("style", name)
    : name;

const fieldOf = (layer: Layer, name: string) =>
  layer.fields.find((f) => f.name === name);
/** The classes of an element whose style is said with utilities, or undefined. */
export function classesOf(layer: Layer | undefined) {
  if (!layer?.html || layer.drawing || !appInfo().utilities) return;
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
  const plain = name.startsWith("style/") ? name.slice("style/".length) : name;
  if (!utilityProps.has(plain) || plainName(layer.name, plain) !== name)
    return false;
  const field = fieldOf(layer, name);
  if (!field || field.utility !== undefined) return !!field;
  const styled = (f: Property) =>
    styleNames.has(f.name.replace(/^style\//, "")) &&
    plainName(layer.name, f.name.replace(/^style\//, "")) === f.name &&
    f.utility === undefined &&
    (f.value !== undefined || f.locked !== undefined);
  if (styled(field) && !field.unlock) return false;
  if (field.value !== undefined) return false;
  return classes.length > 0 || !layer.fields.some(styled);
}
/** The class list with other values for some styles. */
export const withUtilities = (
  layer: Layer,
  values: Readonly<Record<string, Value | undefined>>,
) =>
  writeUtilities(
    classesOf(layer) ?? [],
    Object.fromEntries(
      Object.entries(values).map(([name, value]) => [
        name.replace(/^style\//, ""),
        value,
      ]),
    ),
    appInfo().utilities!,
  ).join(" ") || undefined;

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
  if (!theme || !classes) return plain;
  const uses = readUtilities(classes, theme);
  const fields = plain.fields.map((field): Property => {
    const name = field.name.replace(/^style\//, "");
    if (!utilityProps.has(name) || plainName(layer.name, name) !== field.name)
      return field;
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
  return { ...plain, fields };
}

function lift(layer: Layer): Layer {
  const style = layer.html && layer.fields.find((f) => f.name === "style");
  // Code decides about all of it.
  if (!style || (style.locked && !style.unlock)) return layer;
  const { parts = [], locked, unlock } = style;
  const shared = locked ? { locked, unlock } : undefined;
  const fields = Object.entries(styleFields).map(([own, spec]): Property => {
    const part = parts.find((p) => p.name === own);
    return {
      ...shared,
      ...(part?.locked && { unlock: undefined }),
      ...spec,
      ...part,
      name: plainName(layer.name, own),
    } as Property;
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

/** What an engine sent, the way the inspector and the canvas use it. */
export function readModel(model: WireModel, source: string): Model {
  const all = expand(model, source, {
    lockParts: false,
    project: appProject(),
  });
  return all.layers.some((l) => l.html)
    ? { ...all, layers: all.layers.map((l) => liftUtilities(lift(l))) }
    : all;
}
