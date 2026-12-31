import type { Category, ComponentInfo } from "./component";
import { components as controls } from "./components";
import type { PropField } from "./fields";
import { styled } from "./html";
import { rules } from "./nesting";
import { layoutPresets, presets, starters, type PaletteItem } from "./palette";
import { primitives } from "./primitives";

export type {
  Binding,
  Category,
  ComponentInfo,
  EventBinding,
  Slot,
} from "./component";
export {
  htmlInfo,
  insertable,
  styleFields,
  swapsOf,
  type HtmlInfo,
} from "./html";
export {
  fromOf,
  componentOfLayer,
  moduleOf,
  moduleOfFile,
  noProject,
  pathFrom,
  relativeTo,
  specifierOf,
  type Project,
  type ProjectComponent,
} from "./project";
export type { CssSyntax, Field, PropField, RichField, Variant } from "./fields";
export type { Problem, ScreenNode } from "./nesting";
export { elementsIn, presets, type PaletteItem } from "./palette";
export { synonyms, tagWords, words } from "./synonyms";

/**
 * Format and content version. Removing or renaming an entry, field or option is
 * a major change. Additions are minor. The tests compare it with baseline.ts.
 */
export const catalogVersion = "1.10.0";

const definitions = { ...primitives, ...controls };
export type ComponentName = keyof typeof definitions;
export const componentNames = Object.keys(definitions) as ComponentName[];

/**
 * What a person calls an element in an editor. Every component passes it on to the page, where
 * nothing reads it.
 */
export const nameAttribute = "data-nox-name";

/** Everything an editor knows about each component. */
export const components = Object.fromEntries(
  componentNames.map((name): [ComponentName, ComponentInfo] => [
    name,
    {
      slots: {},
      bindings: {},
      events: {},
      omitted: [],
      ...definitions[name],
      props: {
        ...(definitions[name] as Partial<ComponentInfo>).props,
        // Each of them renders one element, which gets both.
        ...(Object.hasOwn(primitives, name) && styled),
        [nameAttribute]: { kind: "text" },
      },
      name,
      from: "@lesomnus/nox",
    },
  ]),
) as Record<ComponentName, ComponentInfo>;

/** Components with children an editor can add, move and remove. */
export const containers: readonly ComponentName[] = componentNames.filter(
  (name) => {
    const accepts = components[name].slots.children?.accepts;
    return accepts === "any" || accepts?.some((child) => /^[A-Z]/.test(child));
  },
);

const allFields = new WeakMap<ComponentInfo, Record<string, PropField>>();
/** Every property that a file can set: the static ones and those that take elements. */
export function fieldsOf(info: ComponentInfo): Record<string, PropField> {
  let fields = allFields.get(info);
  if (fields) return fields;
  fields = { ...info.props };
  for (const [name, { accepts, required }] of Object.entries(info.slots)) {
    if (name === "children") continue;
    const only = accepts === "any" ? undefined : accepts;
    fields[name] = {
      ...(fields[name] ?? { kind: "slot", ...(required && { required }) }),
      ...(only && { accepts: only.filter((n) => /^[A-Z]/.test(n)) }),
    };
  }
  allFields.set(info, fields);
  return fields;
}

/** What the catalog says about a layer, or nothing for a component of the app. */
export const infoOf = (name: string): ComponentInfo | undefined =>
  Object.hasOwn(components, name)
    ? components[name as ComponentName]
    : undefined;

/**
 * What a place in a component is made for, the usual one first: what its slot names, and what can
 * only be there.
 */
export function suitsOf(name: string, slot = "children"): readonly string[] {
  const slots = infoOf(name)?.slots;
  const { suits = [] } = slots?.[slot] ?? {};
  if (!slots || slot !== "children") return suits;
  const elsewhere = Object.values(slots).flatMap((s) => s.suits ?? []);
  return [
    ...suits,
    ...componentNames.filter(
      (n) => components[n].parents?.includes(name) && !elsewhere.includes(n),
    ),
  ];
}

/** Whether a literal between the tags is allowed. It is edited as `content`. */
export function holdsText(name: string) {
  const accepts = infoOf(name)?.slots.children?.accepts;
  return accepts === "any" || !!accepts?.includes("text");
}

export type {
  Command,
  EditCommand,
  Layer,
  LayerScope,
  ListValue,
  Model,
  NodeCommand,
  Part,
  Path,
  Placement,
  Property,
  Scalar,
  SourceComponent,
  SourceProblem,
  Value,
  WireLayer,
  WireModel,
  WireProperty,
} from "./model";
export { expand, fillSlots } from "./expand";

export const { nestingProblem, htmlProblem, insideProblem, lintScreen } =
  rules(components);

/** Components that can be inserted directly into a parent, which may be one the catalog does not know. */
export function available(parent: string): string[] {
  return componentNames.filter((name) => !nestingProblem(name, [parent]));
}

export const categories: readonly Category[] = [
  "Layout",
  "Text",
  "Media",
  "Controls",
  "Navigation",
  "Sections",
  "Data",
  "Discussion",
];

const spoken = (name: string) =>
  name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/ ([A-Z])/g, (part) => part.toLowerCase());

/** Layout presets followed by one entry for every component. */
export const palette: readonly PaletteItem[] = [
  ...layoutPresets,
  ...componentNames.map(
    (name): PaletteItem => ({
      id: components[name].id,
      label: spoken(name),
      component: name,
      category: components[name].category,
      snippet: presets[name],
      ...(starters[name] && { starter: starters[name] }),
    }),
  ),
];

/** Find what an `insert` or `wrap` command names. */
export const paletteItem = (name: string) =>
  palette.find((item) => item.id === name) ??
  palette.find(
    ({ id, component }) =>
      component === name && id === components[component].id,
  );
