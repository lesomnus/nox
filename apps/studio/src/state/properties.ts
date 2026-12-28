import {
  styleFields,
  type Layer,
  type NodeCommand,
  type Part,
  type Property,
  type PropField,
  type Value as AnyValue,
} from "../../../../tooling/catalog";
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
};
export type Look = {
  /** The component or the element that it is from. */
  from: string;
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

const styles: Readonly<Record<string, PropField>> = styleFields;

const isCode = (part: Part): boolean =>
  part.locked !== undefined || !!part.parts?.some(isCode);
const valueOf = (part: Part): AnyValue | undefined =>
  part.value ??
  (part.parts?.some((p) => p.name !== undefined)
    ? Object.fromEntries(part.parts.map((p) => [p.name, valueOf(p)!]))
    : part.parts?.map((p) => valueOf(p)!));

/** What people call the kind of a layer. */
const called = (layer: Layer) => layer.project ?? layer.name;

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
    const value = valueOf(field);
    if (value === undefined || value === "") return [];
    return [
      { name: field.name, section: sectionOf(layer, field), value, said },
    ];
  });
  const kind = layer.html ? "html" : isPrimitive(layer) ? "primitive" : "other";
  return { look: { from: called(layer), kind, values }, code };
}

/** The field of a layer that means the same as one that was copied. */
function fieldFor(layer: Layer, look: Look, copied: Copied) {
  const { name, section } = copied;
  const names =
    look.kind === "html" && name !== "className"
      ? [plain(name), partName("style", plain(name))]
      : name.startsWith("style/") && layer.html
        ? [plainStyle(layer, plain(name))]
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

export type Fit = {
  values: Record<string, AnyValue | undefined>;
  /** How many of the copied properties the layer can have, also if it has them already. */
  fits: string[];
  /** What it does not have, what its code decides, and what takes other values there. */
  missing: string[];
  code: string[];
  other: string[];
};
/** What a look changes about a layer. `below` leaves out what a rule for narrow elements cannot say. */
export function fitTo(layer: Layer, look: Look, below = false): Fit {
  const fit: Fit = { values: {}, fits: [], missing: [], code: [], other: [] };
  for (const copied of look.values) {
    const { value, said, name } = copied;
    const field = fieldFor(layer, look, copied);
    if (!field || (below && field.kind === "breakpoints")) {
      fit.missing.push(said);
      continue;
    }
    if (field.locked !== undefined) {
      fit.code.push(said);
      continue;
    }
    if (!takes(field, value, called(layer) === look.from)) {
      fit.other.push(said);
      continue;
    }
    fit.fits.push(name);
    // What applies anyway leaves nothing in the code.
    const usual =
      !below &&
      (field.kind === "choice" || field.kind === "boolean") &&
      field.default !== undefined &&
      value === field.default;
    const next = usual ? undefined : value;
    if (JSON.stringify(valueOf(field)) !== JSON.stringify(next))
      fit.values[field.name] = next;
  }
  return fit;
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
): string {
  const applied = new Set(results.flatMap(({ fit }) => fit.fits)).size;
  const reasons = (
    [
      ["missing", (name, what) => `${name} has no ${what}`],
      ["other", (name, what) => `${name} takes other values for ${what}`],
      ["code", (name, what) => `code decides ${what} of ${name}`],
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
  return `${[said, ...reasons].join("; ")}.`;
}

/** The storage of the browser can be denied. */
let latest: Look | undefined;
/** What was copied last, also in another window or before Studio was loaded again. */
function copiedLook(): Look | undefined {
  const { from, kind, values } = load<Look>("look");
  return from && kind && Array.isArray(values)
    ? { from, kind, values }
    : latest;
}
export const hasLook = () => !!copiedLook();

/** Remember how the layer looks that was selected last. */
export function copyProperties() {
  const layer = activeLayer(getState());
  if (!layer) return;
  const { look, code } = lookOf(withPending(layer));
  const left = code.length ? ` Code decides its ${listed(code)}.` : "";
  if (!look.values.length)
    return notify(`${look.from} has no properties to copy.${left}`);
  latest = look;
  save("look", look);
  notify(`Copied ${counted(look.values.length)} of ${look.from}.${left}`);
}

/** Give every selected layer the properties that were copied, as far as it has them. */
export function pasteProperties() {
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
      const fit = fitTo(now, look, below !== undefined);
      return [{ id, name: called(layer), fit }];
    });
    const commands = results.flatMap(({ id, fit }): NodeCommand[] =>
      Object.keys(fit.values).length
        ? propCommands(id, fit.values as Record<string, AnyValue>)
        : [],
    );
    const text = pasteReport(results);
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
