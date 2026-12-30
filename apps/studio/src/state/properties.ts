import {
  styleFields,
  type Layer,
  type NodeCommand,
  type Part,
  type Property,
  type PropField,
  type Value as AnyValue,
} from "../../../../tooling/catalog";
import { sizes } from "../../../../tooling/catalog/sizes";
import {
  themeTokens,
  type ThemeTokenKind,
} from "../../../../src/primitives/tokens";
import { nodeOf } from "../canvas/dom";
import { measure } from "../canvas/preview";
import {
  isNox,
  sectionOf,
  spokenWithin,
  type SectionName,
} from "../inspector/sections";
import { valid } from "../source/value";
import { isPrimitive, plainStyle } from "./html";
import { partName } from "./parts";
import { load, save } from "./persist";
import {
  activeLayer,
  consented,
  getState,
  layerById,
  layerNow,
  nameOfLayer,
  notify,
  propCommands,
  runChoice,
  withPending,
} from "./store";

/*
 * Copies how a layer looks and is laid out, without the layer. What it says, does or is called stays
 * with it, and so does the place that it has in its container.
 */

/** One property as it was copied. Everything in it can be kept as JSON. */
type Copied = {
  /** As the field of the layer is called, such as `gap` or `style/opacity`. */
  name: string;
  section: SectionName;
  value: AnyValue;
  /** What a person calls it. */
  said: string;
  /** The tokens that it can be, for a layer without them. */
  tokens?: ThemeTokenKind;
};
export type Look = {
  /** The component or the element that it is from. */
  from: string;
  /** What Layers calls that layer. */
  called?: string;
  /** Where its names are from. A `style` means the same everywhere, a property only by its name. */
  kind: "html" | "primitive" | "other";
  values: Copied[];
};

const design: ReadonlySet<SectionName> = new Set([
  "Layout",
  "Size",
  "Spacing",
  "Typography",
  "Appearance",
]);
/** Which element it is, where it lies, and which cells it covers. */
const own: ReadonlySet<string> = new Set(
  "as x y anchor row column span rowSpan colSpan".split(" "),
);
const plain = (name: string) => name.replace(/^style\//, "");
const isStyle = (layer: Layer, name: string) =>
  Object.hasOwn(styleFields, plain(name)) &&
  plainStyle(layer, plain(name)) === name;

/** Whether a field says how a layer looks. */
export function isDesign(layer: Layer, field: Property) {
  const { name, kind } = field;
  if (kind === "slot" || kind === "function" || field.filled) return false;
  // The other attributes say what the element is or shows, such as the width of a picture.
  if (layer.html) return name === "className" || isStyle(layer, name);
  if (own.has(name)) return false;
  const section = sectionOf(layer, field);
  if (design.has(section)) return true;
  // Nobody knows what a component of the app means with a name. A choice such as a tone is a look.
  return section === "Behavior" && kind === "choice" && !isNox(layer);
}

/** What only fits where it is from, and is pasted only when somebody asks for it. */
const sizeNames: ReadonlySet<string> = new Set(
  "width height minWidth maxWidth minHeight maxHeight".split(" "),
);
const isSize = (name: string) => sizeNames.has(plain(name));
/** What the components of Nox and CSS have other names for. */
const pairs = [
  ["radius", "borderRadius"],
  ["direction", "flexDirection"],
  ["align", "alignItems"],
  ["justify", "justifyContent"],
] as const;
const cssName = new Map<string, string>(pairs);
const noxName = new Map<string, string>(pairs.map(([nox, css]) => [css, nox]));

/** How the canvas lays out a layer and what is around it. */
export type Around = { display: string; parent: string };
const flex = (display: string) => display.includes("flex");
const lays = (display: string) => flex(display) || display.includes("grid");
/** Whether CSS does anything with a style there. */
function works(name: string, display: string, parent: string) {
  if (/^(gap|rowGap|columnGap|alignItems|justifyContent)$/.test(name))
    return lays(display);
  if (/^(flexDirection|flexWrap)$/.test(name)) return flex(display);
  if (/^(gridTemplateColumns|justifyItems)$/.test(name))
    return display.includes("grid");
  if (/^(flexGrow|flexShrink)$/.test(name)) return flex(parent);
  if (name === "alignSelf") return lays(parent);
  return name !== "justifySelf" || parent.includes("grid");
}
/** What a token is in pixels. */
export type Pixels = (
  token: string,
  kind: ThemeTokenKind,
) => number | undefined;
const usualPixels: Pixels = (token, kind) =>
  (sizes as Readonly<Record<string, Readonly<Record<string, number>>>>)[kind]?.[
    token
  ];

const styles: Readonly<Record<string, PropField>> = styleFields;

const isCode = (part: Part): boolean =>
  part.locked !== undefined || !!part.parts?.some(isCode);
const valueOf = (part: Part): AnyValue | undefined =>
  part.value ??
  (part.parts?.some((p) => p.name !== undefined)
    ? Object.fromEntries(part.parts.map((p) => [p.name, valueOf(p)!]))
    : part.parts?.map((p) => valueOf(p)!));

/** One rule can stand by itself or in a list, and stays as somebody wrote it. */
function asWritten(layer: Layer, field: Property) {
  const value = valueOf(field);
  if (field.kind !== "breakpoints" || !Array.isArray(value)) return value;
  const single = new RegExp(`\\s${field.name}=\\{\\s*\\{`);
  return value.length === 1 && single.test(layer.opening) ? value[0] : value;
}

/** Tells one component from another, also if both have the same name. */
const kindOf = (layer: Layer) => layer.project ?? layer.name;

/** What a layer has of its own, and what of that only its code knows. */
export function lookOf(layer: Layer): { look: Look; code: string[] } {
  const code: string[] = [];
  const values = layer.fields.flatMap((field): Copied[] => {
    // A class says it, and the list of classes is copied.
    if (!isDesign(layer, field) || field.utility !== undefined) return [];
    const said = spokenWithin(field.name, layer);
    if (isCode({ ...field, locked: field.unlock ? undefined : field.locked })) {
      code.push(said);
      return [];
    }
    const value = asWritten(layer, field);
    if (value === undefined || value === "") return [];
    return [
      {
        ...{ name: field.name, section: sectionOf(layer, field), value, said },
        ...(field.tokens && { tokens: field.tokens }),
      },
    ];
  });
  const kind = layer.html ? "html" : isPrimitive(layer) ? "primitive" : "other";
  return {
    look: { from: kindOf(layer), called: nameOfLayer(layer), kind, values },
    code,
  };
}

/** The field of a layer that means the same as one that was copied. */
function fieldFor(layer: Layer, look: Look, copied: Copied) {
  const { name, section } = copied;
  const css = cssName.get(name);
  const nox = noxName.get(plain(name));
  const names =
    look.kind === "html" && name !== "className"
      ? layer.html
        ? [plainStyle(layer, plain(name))]
        : [
            ...(nox && isNox(layer) ? [nox] : []),
            ...[plain(name), partName("style", plain(name))],
          ]
      : layer.html && name.startsWith("style/")
        ? [plainStyle(layer, plain(name))]
        : layer.html && look.kind === "primitive" && css
          ? [plainStyle(layer, css)]
          : [name];
  const found = names
    .map((name) => layer.fields.find((f) => f.name === name))
    .find(
      (f) =>
        f &&
        isDesign(layer, f) &&
        // The `align` of a Text is about its lines, and that of a Stack about what is in it.
        (sectionOf(layer, f) === section || layer.html || look.kind === "html"),
    );
  if (found) return found;
  // A primitive takes every style, and shows most of them only once they are set.
  const style = plain(name);
  if (look.kind === "primitive" && name !== style && isPrimitive(layer))
    return { ...styles[style], name } as Property;
}
/** Whether a field can have a value from the same field of another layer. */
const takes = (field: PropField, value: AnyValue, alike: boolean) =>
  typeof value === "object" ? alike : valid(field, value);

/** The value in the words of another layer: pixels for a token, or the token for its pixels. */
function translated(
  field: Property,
  { value, tokens }: Copied,
  pixels: Pixels,
  html: boolean,
) {
  if (typeof value === "string" && tokens && html && !valid(field, value))
    return pixels(value, tokens);
  const kind = field.tokens;
  const plain = typeof value === "string" ? /^([\d.]+)px$/.exec(value) : null;
  const px = plain ? Number(plain[1]) : value;
  if (typeof px !== "number" || !kind || html) return;
  return Object.keys(themeTokens[kind]).find((t) => pixels(t, kind) === px);
}

export type Fit = {
  values: Record<string, AnyValue | undefined>;
  /** How many of the copied properties the layer can have, also if it has them already. */
  fits: string[];
  /** What it does not have, what its code decides, and what takes other values there. */
  missing: string[];
  code: string[];
  other: string[];
  /** What CSS would do nothing with, and the sizes that stay as they are. */
  idle: string[];
  sizes: string[];
  /** What has another name or another value there, such as `radius became border radius`. */
  changed: string[];
};
export type FitOptions = {
  /** Leaves out what a rule for narrow elements cannot say. */
  below?: boolean;
  /** Takes the size along, to a layer of the same kind. */
  sized?: boolean;
  /** Without it, nothing is known about the layout. */
  around?: Around;
  pixels?: Pixels;
};
/** What a look changes about a layer. */
export function fitTo(
  layer: Layer,
  look: Look,
  {
    below = false,
    sized = false,
    around,
    pixels = usualPixels,
  }: FitOptions = {},
): Fit {
  const fit: Fit = {
    ...{ values: {}, fits: [], missing: [], code: [], other: [] },
    ...{ idle: [], sizes: [], changed: [] },
  };
  const alike = kindOf(layer) === look.from;
  // It can come along, and then the rest of the layout works.
  const display = look.values.find(({ name }) => plain(name) === "display");
  const own = display && fieldFor(layer, look, display);
  const shown =
    own && own.locked === undefined ? String(display.value) : around?.display;
  for (const copied of look.values) {
    const { said, name } = copied;
    if (isSize(name) && !(sized && alike)) {
      fit.sizes.push(said);
      continue;
    }
    const field = fieldFor(layer, look, copied);
    if (!field || (below && field.kind === "breakpoints")) {
      fit.missing.push(said);
      continue;
    }
    if (field.locked !== undefined) {
      fit.code.push(said);
      continue;
    }
    const css = layer.html || field.name.startsWith("style/");
    if (
      css &&
      around &&
      shown !== undefined &&
      !works(plain(field.name), shown, around.parent)
    ) {
      fit.idle.push(said);
      continue;
    }
    const other =
      !alike && (layer.html ? look.kind === "primitive" : look.kind === "html")
        ? translated(field, copied, pixels, !!layer.html)
        : undefined;
    const value = other ?? copied.value;
    if (!takes(field, value, alike)) {
      fit.other.push(said);
      continue;
    }
    fit.fits.push(name);
    const label = spokenWithin(field.name, layer);
    const renamed = plain(field.name) !== plain(name);
    if (renamed || other !== undefined) {
      const unit = (v: AnyValue) => (typeof v === "number" ? `${v} px` : v);
      fit.changed.push(
        other !== undefined
          ? `${said} ${unit(copied.value)} became ${renamed ? `${label} ` : ""}${unit(other)}`
          : `${said} became ${label}`,
      );
    }
    // What applies anyway leaves nothing in the code.
    const usual =
      !below &&
      (field.kind === "choice" || field.kind === "boolean") &&
      field.default !== undefined &&
      value === field.default;
    const next = usual ? undefined : value;
    if (!isSame(field, valueOf(field), next)) fit.values[field.name] = next;
  }
  return fit;
}
/** A rule by itself says the same as a list with only that. */
function isSame(
  { kind }: Property,
  a: AnyValue | undefined,
  b: AnyValue | undefined,
) {
  const text = (value: AnyValue | undefined) =>
    JSON.stringify(
      kind === "breakpoints" && value !== undefined ? [value].flat() : value,
    );
  return text(a) === text(b);
}

const counted = (n: number) => (n === 1 ? "1 property" : `${n} properties`);
/** `gap`, `gap and padding`, or `gap, padding and 3 more`. */
export function listed(names: readonly string[], most = 3) {
  const shown = names.length > most ? names.slice(0, most - 1) : names;
  const rest = names.length - shown.length;
  const all = rest ? [...shown, `${rest} more`] : shown;
  return all.length > 1
    ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`
    : (all[0] ?? "");
}
/** What was pasted and what was not, for the status bar. */
export function pasteReport(
  results: readonly { name: string; fit: Fit }[],
  /** The kind of layer that the size is only for, if somebody asked for the size. */
  sized?: string,
): string {
  const applied = new Set(results.flatMap(({ fit }) => fit.fits)).size;
  const reasons = (
    [
      ["missing", (name, what) => `${name} has no ${what}`],
      ["other", (name, what) => `${name} takes other values for ${what}`],
      ["code", (name, what) => `code decides ${what} of ${name}`],
      ["idle", (name, what) => `${what} would do nothing in ${name}`],
    ] as const satisfies readonly [
      keyof Fit,
      (name: string, what: string) => string,
    ][]
  ).flatMap(([key, say]) => {
    const by = new Map<string, Set<string>>();
    for (const { name, fit } of results)
      if (fit[key].length)
        by.set(name, new Set([...(by.get(name) ?? []), ...fit[key]]));
    return [...by].map(([name, what]) =>
      (say as (name: string, what: string) => string)(name, listed([...what])),
    );
  });
  const said = applied ? `Pasted ${counted(applied)}` : "Nothing was pasted";
  const changed = [...new Set(results.flatMap(({ fit }) => fit.changed))];
  const left = [...new Set(results.flatMap(({ fit }) => fit.sizes))];
  const size = !left.length
    ? []
    : [
        sized
          ? `${listed(left)} only ${left.length > 1 ? "go" : "goes"} to another ${sized}`
          : `${listed(left)} ${left.length > 1 ? "stay as they are" : "stays as it is"}`,
      ];
  return `${[said, ...changed, ...reasons, ...size].join("; ")}.`;
}

/** The storage of the browser can be denied. */
let latest: Look | undefined;
/** What was copied last, also in another window or before Studio was loaded again. */
function copiedLook(): Look | undefined {
  const { from, called, kind, values } = load<Look>("look");
  return from && kind && Array.isArray(values)
    ? { from, called, kind, values }
    : latest;
}
const calledIn = ({ called, from }: Look) =>
  called ?? from.slice(from.lastIndexOf("#") + 1);
export const hasLook = () => !!copiedLook();
/** Whether a size was copied that one of these layers can take. */
export function hasSizeFor(layers: readonly Layer[]) {
  const look = copiedLook();
  return (
    !!look?.values.some(({ name }) => isSize(name)) &&
    layers.some((l) => kindOf(l) === look.from)
  );
}

/** Remember how the layer looks that was selected last. */
export function copyProperties() {
  const layer = activeLayer(getState());
  if (!layer) return;
  const { look, code } = lookOf(withPending(layer));
  const left = code.length ? ` Code decides its ${listed(code)}.` : "";
  if (!look.values.length)
    return notify(`${calledIn(look)} has no properties to copy.${left}`);
  latest = look;
  save("look", look);
  notify(`Copied ${counted(look.values.length)} of ${calledIn(look)}.${left}`);
}

/** What the canvas shows, or nothing while it shows another version. */
function aroundOf(layer: Layer): Around | undefined {
  const node = nodeOf(layer.id);
  return (
    node && {
      display: node.look.display,
      parent: node.parent?.look.display ?? "block",
    }
  );
}
/** Give every selected layer the properties that were copied, as far as it has them. */
export function pasteProperties(sized = false) {
  const look = copiedLook();
  if (!look)
    return notify("Copy the properties of a layer first, with its menu.");
  const { selection } = getState();
  if (!selection.length) return;
  return consented(selection, false, "Paste properties", async (ids) => {
    const { model, below } = getState();
    const results = ids.flatMap((id) => {
      const layer = layerById(getState(), id);
      if (!layer) return [];
      const now = layerNow(withPending(layer));
      const fit = fitTo(now, look, {
        ...{ below: below !== undefined, sized },
        around: aroundOf(now),
        pixels: (token, kind) =>
          measure(token, kind) ?? usualPixels(token, kind),
      });
      return [{ id, name: nameOfLayer(layer), fit }];
    });
    const commands = results.flatMap(({ id, fit }): NodeCommand[] =>
      Object.keys(fit.values).length
        ? propCommands(id, fit.values as Record<string, AnyValue>)
        : [],
    );
    const text = pasteReport(results, sized ? calledIn(look) : undefined);
    if (!commands.length)
      return notify(
        results.some(({ fit }) => fit.fits.length)
          ? `Nothing changed, because the selection has these properties already. ${text.includes(";") ? upper(text.slice(text.indexOf(";") + 2)) : ""}`.trim()
          : text,
      );
    const saved = await runChoice(commands, {
      at: model.revision,
      summary: "Paste properties",
    });
    if (saved) notify(text);
    return saved;
  });
}
const upper = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1);
