import { nameAttribute, type Layer } from "../../../../tooling/catalog";
import { labelOf } from "../inspector/sections";
import { problemWith } from "../source/prop-name";
import { componentNamed } from "./component";
import { scopeOf } from "./shared";
import {
  getSession,
  getState,
  layerById,
  run,
  settleEdits,
  type StudioState,
  wholeModel,
} from "./store";
import { childrenOf } from "./tree";

/** Something of a layer that can become a property of the open component. */
export type Exposable = {
  /** As the command has it. `children` is what is inside. */
  name: string;
  label: string;
  /** What it is now. */
  value: string;
};

const isPlain = (value: unknown) =>
  ["string", "number", "boolean"].includes(typeof value);
/** A value the way the inspector shows it. */
const shown = (value: unknown) =>
  typeof value === "boolean"
    ? value
      ? "On"
      : "Off"
    : String(value) || "Empty";

/** The code of the open component. */
function codeOf({ component, source }: StudioState) {
  const open = componentNamed(wholeModel(), component);
  return open ? source.slice(open.start, open.end) : "";
}
const has = (code: string, name: string) =>
  // An attribute with this name does not get in the way.
  new RegExp(`(?<![\\w$-])${name}(?![\\w$-]|=)`).test(code);

/** What of a layer the uses of the open component could have their own way. */
export function exposable(
  layer: Layer,
  state: StudioState = getState(),
): Exposable[] {
  if (!state.component) return [];
  const own = layer.local || layer.external;
  const values = layer.fields.flatMap((field): Exposable[] => {
    const { name, value, locked } = field;
    const isText = name === "content";
    if (!isPlain(value) || (locked !== undefined && !field.unlock)) return [];
    if (name === nameAttribute || /^content\.\d+$/.test(name)) return [];
    // Studio does not know the types of what the components of the app take.
    if (own && !isText) return [];
    return [{ name, label: labelOf(name, layer), value: shown(value) }];
  });
  // What an element says comes before how it looks.
  values.sort((a, b) => +(b.name === "content") - +(a.name === "content"));
  const { length } = childrenOf(state.model.layers, layer.id);
  const holds = length || layer.fields.some((f) => /^content\b/.test(f.name));
  if (own || layer.drawing || !holds || has(codeOf(state), "children"))
    return values;
  const value = length > 1 ? `${length} layers` : length ? "1 layer" : "Text";
  return [...values, { name: "children", label: "What is inside", value }];
}
export const canExpose = (layer: Layer, state?: StudioState) =>
  exposable(layer, state).length > 0;

/** Why nothing of a layer can become a property, if somebody asks for that. */
export function notExposable(layer: Layer, state: StudioState) {
  if (canExpose(layer, state)) return;
  if (layer.local || layer.external)
    return `Open ${layer.name} first. What is inside of it can become a property.`;
  if (!state.component)
    return "Only what is inside of a component can become a property. Create a component of it first.";
  return "It has no text and no value of its own yet. Set one first.";
}

/** A name for the property that nothing in the component has yet. */
export function nameFor({ name }: Exposable, layer: Layer) {
  if (name === "children") return name;
  const words = name === "content" ? "text" : name.replace(/^(aria|data)-/, "");
  const own = words
    .replace(/[^A-Za-z0-9]+(.)?/g, (_, next = "") => next.toUpperCase())
    .replace(/^[A-Z]/, (first) => first.toLowerCase());
  const [first, ...rest] = layer.name.replace(/\W/g, "");
  const longer = `${first.toLowerCase()}${rest.join("")}${own[0]?.toUpperCase()}${own.slice(1)}`;
  const code = codeOf(getState());
  const isFree = (name: string) => !problemWith(name) && !has(code, name);
  const more = Array.from({ length: 50 }, (_, i) => `${own}${i + 2}`);
  return [own, longer, ...more].find(isFree) ?? own;
}

/** Resolves with what is wrong, or nothing if it worked. */
export async function exposeAs(
  id: string,
  name: string,
  as: string,
): Promise<string | undefined> {
  await settleEdits();
  const state = getState();
  const scope = scopeOf(layerById(state, id));
  const mark = getSession().refusalMark;
  const done = await run(
    { type: "expose", id, name, as, ...(scope && { scope }) },
    { at: state.model.revision },
  );
  if (done) return;
  const refused = getSession().takeRefusals(mark).at(-1);
  if (refused && !refused.outside) return refused.problem.message;
  return "The component was changed meanwhile. Try again.";
}
