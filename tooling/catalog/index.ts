import type { Category, ComponentInfo } from "./component";
import { components as controls } from "./components";
import type { Field, PropField } from "./fields";
import { rules } from "./nesting";
import { layoutPresets, presets, type PaletteItem } from "./palette";
import { primitives } from "./primitives";

export type {
  Binding,
  Category,
  ComponentInfo,
  EventBinding,
  Slot,
} from "./component";
export type { Field, PropField, RichField } from "./fields";
export type { Problem, ScreenNode } from "./nesting";
export { presets, type PaletteItem } from "./palette";

/**
 * Format and content version. Removing or renaming an entry, field or option is
 * a major change. Additions are minor. The tests compare it with baseline.ts.
 */
export const catalogVersion = "1.0.0";

const definitions = { ...primitives, ...controls };
export type ComponentName = keyof typeof definitions;
export const componentNames = Object.keys(definitions) as ComponentName[];

/** Everything an editor knows about each component. */
export const components = Object.fromEntries(
  componentNames.map((name): [ComponentName, ComponentInfo] => [
    name,
    {
      props: {},
      slots: {},
      bindings: {},
      events: {},
      omitted: [],
      ...definitions[name],
      name,
      from: "@lesomnus/nox",
    },
  ]),
) as Record<ComponentName, ComponentInfo>;

// The first inspector reads this map and treats an unknown kind as a pixel
// input, which would write invalid values. Leave those props to `components`.
const editable = (field: PropField): field is Field =>
  field.kind !== "color" &&
  field.kind !== "breakpoints" &&
  field.unit !== "ratio";

/** The subset of `components[name].props` with text, number and choice controls. */
export const catalog = Object.fromEntries(
  componentNames.map((name) => [
    name,
    Object.fromEntries(
      Object.entries(components[name].props).filter(([, field]) =>
        editable(field),
      ),
    ),
  ]),
) as Record<ComponentName, Record<string, Field>>;

/** Components with children an editor can add, move and remove. */
export const containers: readonly ComponentName[] = componentNames.filter(
  (name) => {
    const accepts = components[name].slots.children?.accepts;
    return (
      accepts === "any" || accepts?.some((child) => /^[A-Z]/.test(child))
    );
  },
);

export type Property = PropField & {
  name: string;
  value?: string | number | boolean;
  locked?: string;
};
export type Layer = {
  id: string;
  name: ComponentName;
  line: number;
  depth: number;
  reorderGroup?: string;
  container: boolean;
  opening: string;
  fields: Property[];
};
export type Model = { revision: string; layers: Layer[]; file: string };
export type Command = { revision: string } & (
  | { type: "set"; id: string; name: string; value: string | number | boolean }
  | { type: "insert"; id: string; name: string }
  | { type: "move"; id: string; to: string }
  | { type: "undo" | "redo" }
);

export const { nestingProblem, lintScreen } = rules(components);

/** Presets that can be inserted directly into a parent. */
export function available(parent: ComponentName) {
  return Object.keys(presets).filter((name) => !nestingProblem(name, [parent]));
}

export const categories: readonly Category[] = [
  "Layout",
  "Text",
  "Media",
  "Controls",
  "Navigation",
  "Sections",
  "Data",
];

const words = (name: string) =>
  name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/ ([A-Z])/g, (part) => part.toLowerCase());

/** Layout presets followed by one entry for every component. */
export const palette: readonly PaletteItem[] = [
  ...layoutPresets,
  ...componentNames.map(
    (name): PaletteItem => ({
      id: components[name].id,
      label: words(name),
      component: name,
      category: components[name].category,
      snippet: presets[name],
    }),
  ),
];
