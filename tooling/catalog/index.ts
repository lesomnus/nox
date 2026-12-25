import type { Category, ComponentInfo } from "./component";
import { components as controls } from "./components";
import type { PropField } from "./fields";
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

/** Whether a literal between the tags is allowed. It is edited as `content`. */
export function holdsText(name: ComponentName) {
  const accepts = components[name].slots.children?.accepts;
  return accepts === "any" || !!accepts?.includes("text");
}

export type Property = PropField & {
  name: string;
  value?: string | number | boolean;
  locked?: string;
};
export type Layer = {
  /** Valid for one revision only. */
  id: string;
  name: ComponentName;
  line: number;
  /** Position in the source, in UTF-16 units. `opening` starts at `start`. */
  start: number;
  end: number;
  depth: number;
  /**
   * Place among the JSX elements of the element around it. Absent when code
   * decides where the element appears, so it cannot be moved or removed.
   */
  index?: number;
  reorderGroup?: string;
  container: boolean;
  opening: string;
  fields: Property[];
};
export type Model = { revision: string; layers: Layer[]; file: string };
/**
 * An edit of one element. `index` counts the JSX elements directly inside a
 * container before the edit, and means the end when omitted.
 */
export type NodeCommand =
  | { type: "set"; id: string; name: string; value: string | number | boolean }
  /** Return a property to its default. */
  | { type: "unset"; id: string; name: string }
  /** `name` is a component or the id of a palette item. */
  | { type: "insert"; id: string; name: string; index?: number }
  | { type: "move"; id: string; to: string }
  | { type: "reparent"; id: string; parent: string; index?: number }
  /** Put a new container around an element, or around it and its siblings up to `to`. */
  | { type: "wrap"; id: string; name: string; to?: string }
  /** Remove a container and keep what is inside. */
  | { type: "unwrap"; id: string }
  /** Turn a container into another one, with the properties both of them have. */
  | { type: "retag"; id: string; name: string }
  /**
   * Insert elements written as JSX. They can only be catalog components, under their own names,
   * with literal properties.
   */
  | { type: "paste"; id: string; source: string; index?: number }
  | { type: "duplicate"; id: string }
  | { type: "remove"; id: string };
export type EditCommand =
  | NodeCommand
  /** All of the commands or none. Their IDs refer to the source before the batch. */
  | { type: "batch"; commands: EditCommand[] };
export type Command = { revision: string } & (
  | EditCommand
  | { type: "undo" | "redo" }
);

export const { nestingProblem, lintScreen } = rules(components);

/** Components that can be inserted directly into a parent. */
export function available(parent: ComponentName): string[] {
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
