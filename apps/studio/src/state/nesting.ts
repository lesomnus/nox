import {
  elementsIn,
  type Model,
  htmlInfo,
  infoOf,
  insideProblem,
  nestingProblem,
  paletteItem,
  swapsOf,
  type Layer,
  type ScreenNode,
} from "../../../../tooling/catalog";
import { ownItem, ownOf } from "./app";
import { circleWith } from "./circle";
import { propOf } from "./slots";
import { childrenOf, parentOf, pathTo } from "./tree";

/** Whether the catalog says nothing about it. It can have the same name as a component of Nox. */
export const isForeign = (layer: Layer) =>
  !!(layer.html || layer.local || layer.external || layer.fragment);
/** The name for the rules of the catalog. */
export const catalogName = (layer: Layer) =>
  isForeign(layer) ? "" : layer.name;
/** The same, or the tag for the rules of HTML. */
const ruledName = (layer: Layer) =>
  layer.html && !layer.drawing ? layer.name : catalogName(layer);
const props = (layer: Layer) =>
  Object.fromEntries(
    layer.fields.flatMap((f) =>
      f.value === undefined || f.locked ? [] : [[f.name, f.value]],
    ),
  );
/** A layer for the rules, with what HTML has to know about it. */
const placed = (layer: Layer): ScreenNode => ({
  name: ruledName(layer),
  title: layer.name,
  root: ownOf(layer)?.root,
  props: props(layer),
});
const aroundOf = (layers: readonly Layer[], id: string) =>
  // A fragment holds what the layer around it does.
  pathTo(layers, id)
    .filter((l) => !l.fragment)
    .map(placed);
/** The component behind a component name or a palette id. */
export const componentOf = (name: string) =>
  ownItem(name)?.name ?? paletteItem(name)?.component ?? name;

/** A component that holds a line of text rather than a layout. */
export function isInline(layer: Layer) {
  const accepts = infoOf(catalogName(layer))?.slots.children?.accepts;
  return (
    Array.isArray(accepts) &&
    accepts.includes("text") &&
    !accepts.includes("Stack")
  );
}

/** An element of HTML that holds a line of text, such as a paragraph. */
export function isLine(layer: Layer) {
  const info = layer.html && !layer.drawing ? htmlInfo(layer.name) : undefined;
  return !!info?.text && !info.container;
}

/**
 * Whether a line of text without anything else in it takes a layer that goes on a line, such as a
 * link. It is no container, so only a drag among its words leads into it.
 */
export function takesWord(
  layers: readonly Layer[],
  line: Layer,
  moved: Layer,
): boolean {
  if (!isLine(line) || line.container || line.locked) return false;
  if (!moved.html || !htmlInfo(moved.name)?.is.includes("phrasing"))
    return false;
  return !refusal(layers, { ...line, container: true }, moved);
}

/** What a layer brings along that HTML does not allow in another place, although it does here. */
function comesAlong(
  layers: readonly Layer[],
  moved: Layer,
  around: readonly ScreenNode[],
) {
  const start = layers.findIndex((l) => l.id === moved.id);
  if (start < 0) return;
  const here = aroundOf(layers, moved.id).slice(
    0,
    moved.fragment ? undefined : -1,
  );
  const path: { depth: number; node: ScreenNode }[] = [];
  for (const layer of layers.slice(start)) {
    if (layer !== layers[start] && layer.depth <= moved.depth) return;
    if (layer.fragment) continue;
    while (path.length && path.at(-1)!.depth >= layer.depth) path.pop();
    const node = placed(layer);
    const inner = path.map((p) => p.node);
    const problem = insideProblem(node, [...around, ...inner]);
    if (problem && problem !== insideProblem(node, [...here, ...inner]))
      return problem;
    path.push({ depth: layer.depth, node });
  }
}

/** The elements that an item of the palette puts into a file, by its name. */
function partsOf(name: string) {
  const own = ownItem(name);
  const item = own ? undefined : paletteItem(name);
  const jsx = own
    ? (own.presets?.find((p) => p.id === name)?.template ?? own.template)
    : item && `${item.snippet(item.component)}${item.starter ?? ""}`;
  if (!jsx) return [];
  let parts = known.get(jsx);
  if (!parts) {
    parts = elementsIn(jsx);
    // The starter is inside of what the snippet has.
    const inside = item?.starter ? elementsIn(item.starter).length : 0;
    parts = parts.map((part, i) =>
      i < parts!.length - inside ? part : { ...part, depth: part.depth + 1 },
    );
    known.set(jsx, parts);
  }
  return parts;
}
const known = new Map<string, ReturnType<typeof elementsIn>>();
/** The same for what a new component has inside from the start, such as the field of a discussion. */
function comesInside(name: string, around: readonly ScreenNode[]) {
  const path: { depth: number; node: ScreenNode }[] = [];
  for (const { name: tag, depth } of partsOf(name)) {
    while (path.length && path.at(-1)!.depth >= depth) path.pop();
    const node = { name: infoOf(tag) || htmlInfo(tag) ? tag : "" };
    const inner = path.map((p) => p.node);
    // The rules for the outermost one know more about it.
    const problem = depth && insideProblem(node, [...around, ...inner]);
    if (problem) return problem;
    if (tag) path.push({ depth, node });
  }
}

/** Why a component, or a layer with all that it holds, cannot go into a layer. */
export function refusal(
  layers: readonly Layer[],
  parent: Layer,
  item: string | Layer,
  /** The property it becomes the value of, instead of a child. */
  slot?: string,
  /** The layers that it comes from. */
  from: readonly Layer[] = layers,
): string | undefined {
  // A fragment in a property holds what the property does.
  if (!slot && parent.fragment && propOf(parent)) {
    const outer = parentOf(layers, parent.id);
    if (outer) return refusal(layers, outer, item, propOf(parent), from);
  }
  const moved = typeof item === "string" ? undefined : item;
  // What moves within a component was in it before.
  const circle = moved ? undefined : circleWith(item as string);
  if (circle) return circle;
  const own = typeof item === "string" ? ownItem(item) : ownOf(item);
  if (own?.parents && !own.parents.includes(parent.name))
    return `${own.name} belongs directly inside ${own.parents.join(" or ")}.`;
  const node: ScreenNode =
    typeof item !== "string"
      ? placed(item)
      : own
        ? { name: "", title: own.name, root: own.root }
        : { name: componentOf(item) };
  const component = node.name;
  const ancestors = aroundOf(layers, parent.id);
  if (slot && isPart(component)) return nestingProblem(component, ["div"]);
  // What the catalog does not know can be an icon as well as anything else.
  const isFree = slot && (!component || htmlInfo(component));
  const problem =
    (isFree
      ? insideProblem(node, ancestors)
      : nestingProblem(node, ancestors, slot)) ??
    (moved
      ? comesAlong(from, moved, ancestors)
      : comesInside(item as string, ancestors));
  if (problem || slot) return problem;
  // It can be there in code. A new one would be a block in the middle of a sentence.
  const isNew = !moved || parentOf(from, moved.id)?.id !== parent.id;
  if (isLine(parent) && !htmlInfo(component) && isNew)
    return `${parent.name} holds only text and what goes on a line of text.`;
  if (!parent.container)
    return `Code controls what is inside this ${parent.name}.`;
  // Possible in code, but a designer adding text means a new line of it.
  if (isInline(parent) && (component === "Text" || parent.name === "Text"))
    return `${parent.name} holds a single line of text.`;
}
/** Why a component made of a layer could not take its place, or undefined. */
export function refusalOfComponent(
  layers: readonly Layer[],
  layer: Layer,
): string | undefined {
  // A property takes any component.
  if (propOf(layer)) return;
  const parent = parentOf(layers, layer.id);
  if (parent?.fragment) return refusalOfComponent(layers, parent);
  const { accepts } =
    infoOf(parent ? catalogName(parent) : "")?.slots.children ?? {};
  if (!parent || !Array.isArray(accepts)) return;
  return `${parent.name} only takes ${accepts.join(" or ")}, and no other component. Make one of the ${parent.name} or of what is inside.`;
}
/** What a table has once, for both kinds of tables. */
const once: Record<string, string> = {
  TableHeader: "header",
  thead: "header",
  TableFooter: "footer",
  tfoot: "footer",
  TableCaption: "caption",
  caption: "caption",
};
/** Why a table does not take another part, or undefined. */
export function taken(layers: readonly Layer[], parent: Layer, name: string) {
  const part = ownItem(name) ? undefined : once[componentOf(name)];
  const inside = (id: string): boolean =>
    childrenOf(layers, id).some((l) =>
      l.fragment ? inside(l.id) : once[ruledName(l)] === part,
    );
  return part && inside(parent.id)
    ? `This table has a ${part} already. Select it to change it.`
    : undefined;
}
/** Whether HTML has a place for it only in the element it belongs to, such as an item in a list. */
export const isPart = (tag: string) => htmlInfo(tag)?.is.length === 0;
/**
 * Why a new component cannot go into a layer. Different from one that is there already, it can
 * go into a line of text, such as a line break.
 */
export function refusalOfNew(
  layers: readonly Layer[],
  parent: Layer,
  name: string,
  slot?: string,
) {
  const tag = ownItem(name) ? undefined : htmlInfo(componentOf(name));
  const line = parent.html && !parent.drawing && htmlInfo(parent.name);
  const goes =
    !slot &&
    tag?.is.includes("phrasing") &&
    line &&
    !line.container &&
    line.holds.includes("phrasing");
  if (!goes)
    return (
      refusal(layers, parent, name, slot) ??
      (slot ? undefined : taken(layers, parent, name))
    );
  return nestingProblem(componentOf(name), aroundOf(layers, parent.id));
}
const controls = new Set([
  ...["input", "textarea", "select"],
  ...["Checkbox", "Radio", "Switch", "SegmentedControl"],
  ...["ValueMenu", "DatePicker"],
]);
const isControl = (layer: Layer) => controls.has(ruledName(layer));
/**
 * Whether a layer has all that it is for: a field with its control, or a row of a label and a
 * control. What is inserted next to them goes on after it, and only on purpose into it.
 */
export function isFull(layers: readonly Layer[], layer: Layer, name?: string) {
  const inside = childrenOf(layers, layer.id);
  if (catalogName(layer) === "FormField") return inside.some(isControl);
  const isRow =
    catalogName(layer) === "Stack" &&
    layer.fields.some((f) => f.name === "direction" && f.value === "row");
  if (!isRow || name === undefined || inside.length !== 2) return false;
  if (!inside.some(isControl)) return false;
  if (!inside.some((l) => ["Text", "label", "span"].includes(ruledName(l))))
    return false;
  const component = componentOf(name);
  return (
    component === "FormField" ||
    controls.has(component) ||
    partsOf(name).some((part) => controls.has(part.name))
  );
}
/** The plain containers, which can stand in for each other. */
export const boxes = ["Stack", "Grid", "Box"] as const;
/** What a layer could be instead, if its place and its content allow it. */
export const kindsFor = (layer: Layer): readonly string[] =>
  layer.html && !layer.drawing
    ? swapsOf(layer.name)
    : isForeign(layer)
      ? []
      : boxes.some((b) => b === layer.name)
        ? boxes.filter((b) => b !== layer.name)
        : [];
/** Whether a layer can become another kind where it is and with what it holds. */
export function canBecome(
  layers: readonly Layer[],
  layer: Layer,
  name: Layer["name"],
) {
  if (!kindsFor(layer).includes(name)) return false;
  const parent = parentOf(layers, layer.id);
  // The way to it is all that counts.
  const next = pathTo(layers, layer.id).map((l) =>
    l === layer ? { ...l, name } : l,
  );
  const self = next.find((l) => l.id === layer.id)!;
  return (
    (!parent || !refusal(layers, parent, name)) &&
    childrenOf(layers, layer.id).every(
      (child) => !refusal(next, self, child, undefined, layers),
    )
  );
}
export const fits = (
  layers: readonly Layer[],
  parent: Layer,
  item: string | Layer,
  slot?: string,
) => !refusal(layers, parent, item, slot);

/** What commands call the place of the screen's first element. */
export const ROOT = "root";
/**
 * Whether a component can be the first of a screen that shows none. An empty `<main>` then holds
 * it.
 */
export function fitsRoot(layers: readonly Layer[], name: string) {
  const component = componentOf(name);
  const parents = (ownItem(name) ?? infoOf(component))?.parents;
  if (!isBare(layers) || parents || circleWith(name)) return false;
  const [only] = layers;
  return only && !only.fragment
    ? !refusal(layers, only, name)
    : !!ownItem(name) || !isPart(component);
}
/** Whether a screen has nothing but fragments, or a single element of HTML without content. */
export const isBare = (layers: readonly Layer[]) =>
  layers.every((l) => l.fragment) ||
  (layers.length === 1 &&
    !!layers[0].html &&
    !!layers[0].container &&
    !layers[0].fields.some((f) => f.name === "content" && f.value));

/** Whether a screen shows nothing yet. */
export const isEmpty = ({ empty, layers }: Pick<Model, "empty" | "layers">) =>
  !!empty || (layers.length > 0 && isBare(layers));

/** Why nothing on the screen can hold a component, or undefined. */
export function homeless(layers: readonly Layer[], name: string) {
  if (fitsRoot(layers, name) || layers.some((l) => fits(layers, l, name)))
    return undefined;
  const circle = circleWith(name);
  if (circle) return circle;
  const own = ownItem(name);
  const component = componentOf(name);
  const parents = own ? own.parents : infoOf(component)?.parents;
  if (!own && isPart(component))
    return `${nestingProblem(component, ["div"])} Add that first.`;
  if (parents)
    return `${component} belongs directly inside ${parents.join(" or ")}. Add that first.`;
  const containers = layers.filter((l) => l.container);
  // One that holds a layout refuses it for what it is, and a line of text refuses most things.
  const general = containers.filter((l) => fits(layers, l, "Stack"));
  for (const some of [general, containers]) {
    const reasons = new Set(some.map((l) => refusal(layers, l, name)));
    // Several say more about each container than about the component.
    if (reasons.size === 1) return [...reasons][0];
  }
  return "This screen has no container for it.";
}
