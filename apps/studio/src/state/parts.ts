import type {
  Layer,
  Part,
  Path,
  PropField,
  Property,
  Scalar,
  Variant,
} from "../../../../tooling/catalog";

import { memberOf } from "../../../../tooling/catalog/fields";

/**
 * A part of a property is edited like a property of its own, by a name with its path:
 * `below/0/columns` are the columns of the first rule.
 */
export const partName = (name: string, ...path: Path) =>
  [name, ...path].join("/");
export function splitName(name: string): { name: string; path: Path } {
  const [own, ...rest] = name.split("/");
  return {
    name: own,
    path: rest.map((step) => (/^\d+$/.test(step) ? Number(step) : step)),
  };
}
/** What a person calls it. */
export const lastName = (name: string) => name.split("/").at(-1)!;

const width: PropField = {
  ...{ kind: "number", unit: "px", required: true },
  description:
    "The width of this layer itself, inside of its padding, and not of the screen",
};
export const track: PropField = { kind: "number", unit: "px", tracks: true };
/** The properties that a rule can change. */
export const responsiveFields = (field: Property) =>
  field.kind === "breakpoints" ? field.fields : {};

/** The variant that the parts of an object are, if they say so. */
export function variantOf(
  spec: PropField | undefined,
  parts: readonly Part[] | undefined,
): Variant | undefined {
  if (spec?.kind !== "object" || !spec.variants) return;
  const { by, cases } = spec.variants;
  const value = parts?.find((p) => p.name === by)?.value;
  return cases.find((c) => c.value === value);
}
/** The members that an object with these parts can have. */
export function membersOf(
  spec: PropField | undefined,
  parts: readonly Part[] | undefined,
): Readonly<Record<string, PropField>> {
  if (spec?.kind !== "object") return {};
  const own = variantOf(spec, parts)?.fields;
  if (own) return own;
  if (!spec.rest) return spec.fields;
  const added = (parts ?? []).flatMap(({ name }) => {
    const field = name === undefined ? undefined : memberOf(spec, name);
    return field ? [[name, field] as const] : [];
  });
  // As they are in the file.
  return { ...Object.fromEntries(added), ...spec.fields };
}

const at = (parts: readonly Part[] | undefined, step: string | number) =>
  typeof step === "number"
    ? parts?.[step]
    : parts?.find((p) => p.name === step);

/** The part with this name as a property, also if a rule does not have it yet. */
export function partOf(
  layer: Layer | undefined,
  name: string,
): Property | undefined {
  const direct = layer?.fields.find((f) => f.name === name);
  if (direct) return direct;
  const { name: own, path } = splitName(name);
  const field = layer?.fields.find((f) => f.name === own);
  if (!field || !path.length) return field;
  let part: Part | undefined = { parts: field.parts };
  let spec: PropField | undefined = field;
  for (const step of path) {
    const members = membersOf(spec, part?.parts);
    part = at(part?.parts, step);
    if (typeof step === "string")
      spec =
        spec?.kind === "object"
          ? Object.hasOwn(members, step)
            ? members[step]
            : memberOf(spec, step)
          : step === "width"
            ? width
            : responsiveFields(spec as Property)[step];
    else if (spec?.kind === "list") spec = spec.item;
    else if (spec?.kind !== "breakpoints") spec = track;
    if (!spec) return;
  }
  const locked = field.locked ?? part?.locked;
  return {
    ...spec,
    name,
    value: part?.value,
    parts: part?.parts,
    locked,
    line: part?.line ?? field.line,
    unlock: field.unlock,
  } as Property;
}

/** The parts with another value at a path, or without the member there. */
export function withPart(
  parts: readonly Part[] | undefined,
  [step, ...rest]: Path,
  value: Scalar | undefined,
): Part[] {
  const own = [...(parts ?? [])];
  const index =
    typeof step === "number" ? step : own.findIndex((p) => p.name === step);
  const old = own[index];
  if (rest.length) {
    if (old) own[index] = { ...old, parts: withPart(old.parts, rest, value) };
  } else if (value === undefined) {
    if (old) own.splice(index, 1);
  } else if (old) own[index] = { name: old.name, value };
  else own.push({ ...(typeof step === "string" && { name: step }), value });
  return own;
}

export type Rule = {
  index: number;
  /** Undefined if code decides about it. */
  width?: number;
  part: Part;
};
export const rulesOf = (layer: Layer | undefined): Rule[] =>
  (layer?.fields.find((f) => f.kind === "breakpoints")?.parts ?? []).map(
    (part, index) => {
      const own = at(part.parts, "width")?.value;
      return {
        index,
        part,
        width: typeof own === "number" ? own : undefined,
      };
    },
  );
/** The rules that apply to an element of this width, the one that wins last. */
export const matching = (rules: readonly Rule[], width: number) =>
  rules
    .filter((r) => r.width !== undefined && width < r.width)
    .sort((a, b) => b.width! - a.width!);
/** The rule that decides about a property of an element of this width, instead of the property. */
export function winnerAt(layer: Layer, name: string, width: number) {
  for (const rule of matching(rulesOf(layer), width).reverse()) {
    const part = at(rule.part.parts, name);
    if (part) return { width: rule.width!, value: part.value };
  }
}

const usual = [320, 360, 480, 560, 640, 768, 960, 1024, 1280];
/** A width between those of an element in two frames, so that a rule is for the narrow one only. */
export function breakBetween(narrow: number, wide: number) {
  if (wide - narrow < 1) return;
  return (
    usual.find((w) => narrow < w && w <= wide) ??
    Math.max(Math.floor(narrow) + 1, Math.floor(wide))
  );
}
/** A layer as it is where the rule for a width applies. Its fields are then those of the rule. */
export function layerBelow(layer: Layer, width: number): Layer {
  const field = layer.fields.find((f) => f.kind === "breakpoints");
  if (!field || field.locked) return layer;
  const rules = matching(rulesOf(layer), width - 1);
  const known = responsiveFields(field);
  return {
    ...layer,
    fields: layer.fields.map((f) => {
      if (!Object.hasOwn(known, f.name)) return f;
      const part = rules
        .map((r) => at(r.part.parts, f.name))
        .filter((p) => p !== undefined)
        .at(-1);
      if (!part) return { ...f, inherited: true };
      const { value, parts, locked, line } = part;
      return { ...f, value, parts, locked, line } as Property;
    }),
  };
}
