import {
  components,
  type Layer,
  type Path,
  type Property,
} from "../../../../tooling/catalog";
import { splitName } from "../state/parts";

export const sections = [
  "Content",
  "Slots",
  "Layout",
  "Size",
  "Spacing",
  "Typography",
  "Appearance",
  "Behavior",
  "Accessibility",
] as const;
export type SectionName = (typeof sections)[number];

const list = (section: SectionName, names: string) =>
  names.split(" ").map((name): [string, SectionName] => [name, section]);
const known = new Map([
  ...list(
    "Content",
    "content name src alt label href placeholder display title",
  ),
  ...list(
    "Layout",
    "direction align justify gap wrap rowGap columnGap columns rows below span rowSpan column row anchor x y vertical side",
  ),
  ...list("Size", "ratio basis alignSelf justifySelf fullWidth fillHeight"),
  ...list("Spacing", "gutter inset"),
  // Read out, and never on the screen.
  ...list("Accessibility", "aria-label scrollbarLabel"),
]);
const htmlSections = new Map([
  ...list(
    "Layout",
    "display flexDirection flexWrap alignItems justifyContent gridTemplateColumns gap rowGap columnGap position top right bottom left zIndex",
  ),
  ...list("Size", "flexGrow flexShrink width height"),
  ...list(
    "Typography",
    "fontSize fontWeight lineHeight letterSpacing textAlign color",
  ),
  ...list("Appearance", "className style boxShadow opacity"),
]);
/** The styles that stay hidden until they are set. */
const quiet =
  "flexDirection flexWrap alignItems justifyContent gridTemplateColumns gap rowGap columnGap position top right bottom left zIndex minWidth maxWidth minHeight maxHeight flexGrow flexShrink overflow paddingTop paddingRight paddingBottom paddingLeft marginTop marginRight marginBottom marginLeft border borderRadius boxShadow opacity lineHeight letterSpacing title".split(
    " ",
  );
const text = "variant as font size weight align wrap lines truncate color";
/** Group by meaning so properties added to the catalog find a sensible place. */
export function sectionOf(
  layer: Layer,
  { name, kind, filled }: Property,
): SectionName {
  if (kind === "slot" || filled) return "Slots";
  if (isNox(layer) && layer.name === "Text" && text.split(" ").includes(name))
    return "Typography";
  if (layer.html && htmlSections.has(name)) return htmlSections.get(name)!;
  if (known.has(name)) return known.get(name)!;
  if (/width|height|size$|overflow|grow|shrink/i.test(name)) return "Size";
  if (/padding|margin/i.test(name)) return "Spacing";
  if (
    kind === "color" ||
    /radius|variant|fit|position|effect|animated|frame/i.test(name)
  )
    return "Appearance";
  if (/label$|text|placeholder/i.test(name)) return "Content";
  return "Behavior";
}

const rare = new Set(
  "minWidth maxWidth minHeight maxHeight grow shrink basis alignSelf justifySelf overflow paddingX paddingY rowGap columnGap rows column row position placeholder as font lines"
    .split(" ")
    .concat("effect", "type", "border"),
);
/** Properties most elements leave alone. They stay hidden until they are set. */
export const isRare = (layer: Layer, field: Property) =>
  // Nobody knows which ones of the app matter.
  !layer.project &&
  field.value === undefined &&
  !field.parts &&
  !field.locked &&
  !field.filled &&
  ((layer.html && quiet.includes(field.name)) ||
    (sectionOf(layer, field) === "Behavior"
      ? field.name !== "disabled"
      : rare.has(field.name) &&
        !(layer.name !== "Image" && field.name === "placeholder")));

/** What Studio adds itself, or what means the same everywhere. */
const shared: Record<string, string> = {
  content: "Text",
  "aria-label": "Accessible label",
};
const ofHtml: Record<string, string> = {
  src: "URL",
  alt: "Alt text",
  href: "Link",
};
const ofNox: Record<string, string> = {
  ...ofHtml,
  as: "Element",
  paddingX: "Horizontal",
  paddingY: "Vertical",
};
/** Names that mean something else in every component. */
const ofComponent: Record<string, Record<string, string>> = {
  Icon: { name: "Icon" },
};
const inWords = (name: string) =>
  name[0].toUpperCase() +
  name.slice(1).replace(/[A-Z]/g, (c) => " " + c.toLowerCase());
/** Whether Nox has the component, and not the app or HTML. */
export const isNox = (layer: Layer) =>
  !layer.project && !layer.html && Object.hasOwn(components, layer.name);
/**
 * Studio knows what a property of Nox and of HTML means. One of the app keeps the name that it has
 * there, whatever it is: a `name` is no icon, and an `as` may be anything.
 */
function ownLabel(layer: Layer, name: string) {
  const known = [
    shared,
    ...(layer.html ? [ofHtml] : []),
    ...(isNox(layer) ? [ofComponent[layer.name] ?? {}, ofNox] : []),
  ].find((labels) => Object.hasOwn(labels, name));
  return known ? known[name] : inWords(name);
}
/** Also for a part, which has a name such as `below/0/columns/1`. */
const isTrack = (name: string, path: Path) =>
  name === "below" ? path.length > 1 : /^(columns|rows|grid)/.test(name);
export function labelOf(given: string, layer: Layer) {
  const { name, path } = splitName(given);
  const last = path.at(-1);
  if (last === undefined) return ownLabel(layer, name);
  if (typeof last === "number")
    return `${isTrack(name, path) ? "Track" : "Item"} ${last + 1}`;
  // Images and drawings also have an attribute with this name.
  if (name === "style" && (last === "width" || last === "height"))
    return `${inWords(last)} in style`;
  // A rule has the properties of its layer. Members of an object have names of their own.
  return name === "below" ? ownLabel(layer, last) : inWords(last);
}
/** What a screen reader calls a field. It tells the parts of a layer apart. */
export function spokenName(given: string) {
  const { name, path } = splitName(given);
  if (!path.length) return name;
  const words = path.map((step, i) =>
    typeof step === "string"
      ? step
      : name === "below" && i === 0
        ? `rule ${step + 1}`
        : `${isTrack(name, path) ? "track" : "item"} ${step + 1}`,
  );
  return (name === "below" ? words : [name, ...words]).join(" ");
}
