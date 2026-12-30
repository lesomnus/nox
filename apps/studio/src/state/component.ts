import type {
  Layer,
  Model,
  SourceComponent,
} from "../../../../tooling/catalog";
import { lastOf } from "../source/array";

/** What of a file is on the canvas. */
export type Focus = {
  /** The component that is open by itself. Without one, the file is shown as a screen. */
  component?: string;
  /** The export that the setup of the app shows for the file. */
  shows?: string;
};

const plain = (name: string) => name.replace(/[^\p{L}\d]/gu, "").toLowerCase();
/** The component that the canvas shows for a file. See `componentOf` in `client/setup.ts`. */
export function screenOf(
  { components = [], file }: Model,
  shows?: string,
): SourceComponent | undefined {
  const by = (name: string) =>
    components.find((c) => c.exports?.includes(name));
  if (shows !== undefined) return by(shows);
  const names = components
    .flatMap((c) => c.exports ?? [])
    .filter((name) => /^[A-Z]/.test(name))
    .sort();
  const own = plain(file.replace(/^.*\//, "").replace(/\.tsx$/, ""));
  const first = names.find((name) => plain(name) === own) ?? names[0];
  return by("default") ?? (first === undefined ? undefined : by(first));
}

/** The component that is open, also if the name is there twice. */
export const componentNamed = (
  { components = [] }: Model,
  name: string | undefined,
) =>
  components.find((c) => c.name === name && c.top) ??
  components.find((c) => c.name === name);

/** The innermost component that a place in the file belongs to. */
export const around = (components: readonly SourceComponent[], at: number) =>
  lastOf(components, (c) => c.start <= at && at < c.end);

/** The component to render, so that another one inside of it is on the canvas. */
export function outermost({ components = [] }: Model, inner: SourceComponent) {
  return components.find(
    (c) => c.top && c.start <= inner.start && inner.end <= c.end,
  );
}

/** What the canvas calls a file or what is open of it. */
export const titleOf = (file: string, component?: string) =>
  component ?? file.replace(/^.*\//, "").replace(/\.tsx$/, "");

/** How often the file itself uses one of its components. */
export const usesIn = (
  layers: readonly Layer[],
  { start }: Pick<SourceComponent, "start">,
) => layers.filter((l) => l.local && l.definition?.start === start).length;

const views = new WeakMap<Model, Map<string, Model>>();
/**
 * The layers that belong to what is open. An instance of a component is one unit on a screen: what
 * is inside is changed where the component is open by itself, and only there.
 */
export function viewOf(model: Model, { component, shows }: Focus): Model {
  const { components, layers } = model;
  if (!components) return model;
  const key = `${component ?? ""}#${shows ?? ""}`;
  const known = views.get(model) ?? new Map<string, Model>();
  views.set(model, known);
  const before = known.get(key);
  if (before) return before;
  const open = componentNamed(model, component);
  const screen = open ?? screenOf(model, shows);
  const used = new Map(components.map((c) => [c, usesIn(layers, c) > 0]));
  const isShown = ({ start }: Layer) => {
    const home = around(components, start);
    if (open || home === screen) return home === screen;
    // Code of the file that is in no component, or in one that nothing here shows.
    return !home || !used.get(home);
  };
  const shown = layers.filter(isShown);
  const same = shown.length === layers.length;
  const ids = new Set(shown.map((l) => l.id));
  const view: Model = same
    ? model
    : {
        ...model,
        layers: shown,
        problems: model.problems?.map((p) =>
          p.layer && !ids.has(p.layer) ? { ...p, layer: undefined } : p,
        ),
        ...(open && { empty: undefined }),
      };
  known.set(key, view);
  return view;
}
