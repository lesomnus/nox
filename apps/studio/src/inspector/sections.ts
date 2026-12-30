import {
  components,
  infoOf,
  type Layer,
  type Path,
  type Property,
} from "../../../../tooling/catalog";
import { isPrimitive } from "../state/html";
import { lastName, splitName } from "../state/parts";
import { partOfShorthand } from "../state/shorthand";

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
    "content name src alt label href placeholder display title author replyTo metadata status count reactions myReactions choices items",
  ),
  ...list(
    "Layout",
    "direction align justify gap wrap rowGap columnGap columns collapseAt reverseOnCollapse rows below span rowSpan column row anchor x y vertical side",
  ),
  ...list("Size", "ratio basis alignSelf justifySelf fullWidth fillHeight"),
  ...list("Spacing", "gutter inset"),
  // Read out, and never on the screen.
  ...list("Accessibility", "aria-label scrollbarLabel"),
]);
const htmlSections = new Map([
  ...list(
    "Layout",
    "display flexDirection flexWrap alignItems justifyContent justifyItems gridTemplateColumns gap rowGap columnGap position top right bottom left zIndex",
  ),
  ...list("Size", "flexGrow flexShrink width height"),
  ...list(
    "Typography",
    "fontSize fontWeight lineHeight letterSpacing textAlign color",
  ),
  ...list(
    "Appearance",
    "className style boxShadow opacity borderCollapse borderTop borderRight borderBottom borderLeft borderWidth borderStyle borderColor",
  ),
  ...list(
    "Appearance",
    "borderTopLeftRadius borderTopRightRadius borderBottomRightRadius borderBottomLeftRadius",
  ),
]);
/** What a primitive of Nox says with `className` and `style`, next to its own properties. */
const isLook = (layer: Layer, name: string) =>
  isPrimitive(layer) && /^(className$|style($|\/))/.test(name);
/** What makes no difference for this element, so that nobody has to look past it. */
export const isIdle = (layer: Layer, { name, value, locked }: Property) =>
  lastName(name) === "borderCollapse" &&
  layer.name !== "table" &&
  value === undefined &&
  !locked;
/** The styles that stay hidden until they are set. */
const quiet =
  "flexDirection flexWrap alignItems justifyContent justifyItems gridTemplateColumns gap rowGap columnGap position top right bottom left zIndex minWidth maxWidth minHeight maxHeight flexGrow flexShrink alignSelf justifySelf overflow paddingTop paddingRight paddingBottom paddingLeft marginTop marginRight marginBottom marginLeft border borderCollapse borderTop borderRight borderBottom borderLeft borderRadius boxShadow opacity lineHeight letterSpacing title".split(
    " ",
  );
const text = "variant as font size weight align wrap lines truncate color";
/** Group by meaning so properties added to the catalog find a sensible place. */
export function sectionOf(layer: Layer, field: Property): SectionName {
  const { kind, filled } = field;
  let { name } = field;
  if (kind === "slot" || filled) return "Slots";
  if (isNox(layer) && layer.name === "Text" && text.split(" ").includes(name))
    return "Typography";
  if (isLook(layer, name)) {
    const own = lastName(name);
    if (htmlSections.has(own)) return htmlSections.get(own)!;
    name = own;
  }
  if (layer.html && htmlSections.has(name)) return htmlSections.get(name)!;
  if (isNox(layer) && ofComponent[layer.name]?.[name]) return "Content";
  const { look, slot } = field;
  // One of a few sizes is a look, and a number is a size.
  if (look || (kind === "choice" && /^(size|tone)$/.test(name)))
    return "Appearance";
  // Where something goes, such as a trend, unless it is how a Stack lays out what is in it.
  if (name === "direction" && kind === "choice" && isNox(layer))
    return field.options.includes("row") ? "Layout" : "Content";
  if (known.has(name)) return known.get(name)!;
  if (/^aria-|ScrollbarLabel$/.test(name)) return "Accessibility";
  if (/width|height|size$|overflow|grow|shrink/i.test(name)) return "Size";
  if (/padding|margin/i.test(name)) return "Spacing";
  if (
    kind === "color" ||
    /radius|variant|fit|position|effect|animated|frame/i.test(name)
  )
    return "Appearance";
  if (/label$|text|placeholder/i.test(name)) return "Content";
  // What also takes elements is there to be seen.
  if (kind === "text" && slot) return "Content";
  if (isOfApp(layer) && isSaid(field)) return "Content";
  return "Behavior";
}

/** What a component of the app shows, as far as a name and a type tell. */
const isSaid = ({ name, kind }: Property) =>
  kind === "text"
    ? !/^(className|style|key|ref|type|target|rel|role|locale|pattern|min|max)$|(^i|I)d$/.test(
        name,
      )
    : kind === "number" && name === "value";
const isOfApp = (layer: Layer) =>
  !!(layer.project || layer.local || layer.external) && !layer.html;

const rare = new Set(
  "minWidth maxWidth minHeight maxHeight grow shrink basis alignSelf justifySelf overflow paddingX paddingY rowGap columnGap rows column row position placeholder as font lines"
    .split(" ")
    .concat("effect", "type", "border", "aria-labelledby"),
);
/** Properties most elements leave alone. They stay hidden until they are set. */
export const isRare = (layer: Layer, field: Property) =>
  // Nobody knows which ones of the app matter.
  !isOfApp(layer) &&
  field.value === undefined &&
  !field.parts &&
  !field.locked &&
  !field.filled &&
  ((layer.html && quiet.includes(field.name)) ||
    isLook(layer, field.name) ||
    (sectionOf(layer, field) === "Behavior"
      ? field.name !== "disabled"
      : rare.has(field.name) &&
        !(layer.name !== "Image" && field.name === "placeholder")));

/** What Studio adds itself, or what means the same everywhere. */
const shared: Record<string, string> = {
  content: "Text",
  "aria-label": "Accessible label",
  className: "Classes",
  boxShadow: "Shadow",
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
  CommentDateDivider: { value: "Date", previous: "Previous date" },
  CommentComposer: { value: "Text" },
};
const upper = (text: string) => text[0].toUpperCase() + text.slice(1);
/** What a primitive calls a style that it has a property for. */
const twins: Record<string, string> = {
  ...{ borderRadius: "radius", backgroundColor: "background" },
  ...{ fontSize: "size", fontWeight: "weight", textAlign: "align" },
  ...{ alignItems: "align", justifyContent: "justify" },
};
const inWords = (name: string) =>
  name[0].toUpperCase() +
  name.slice(1).replace(/[A-Z]/g, (c) => " " + c.toLowerCase());
/** Whether Nox has the component, and not the app or HTML. */
export const isNox = (layer: Layer) =>
  !(layer.project || layer.local || layer.external || layer.html) &&
  Object.hasOwn(components, layer.name);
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
const ofAxis = ({ part }: { part: string }) => /^[XY]$/.test(part);
/** Also for a part, which has a name such as `below/0/columns/1`. */
const isTrack = (name: string, path: Path) =>
  name === "below" ? path.length > 1 : /^(columns|rows|grid)/.test(name);
export function labelOf(given: string, layer: Layer) {
  const { name, path } = splitName(given);
  const last = path.at(-1);
  const part = partOfShorthand(given);
  if (part && ofAxis(part)) return ownLabel(layer, `padding${part.part}`);
  if (part && /^border(Top|Right|Bottom|Left)$/.test(lastName(part.base)))
    return `${inWords(lastName(part.base))} ${part.part}`;
  if (part)
    return inWords(
      `${lastName(part.base)
        .replace(/^(border(?=R)|box)/, "")
        .toLowerCase()}${upper(part.part)}`,
    );
  if (last === undefined) return ownLabel(layer, name);
  if (isLook(layer, given)) {
    const label = ownLabel(layer, String(last));
    return Object.hasOwn(infoOf(layer.name)!.props, twins[last] ?? last)
      ? `${label} in style`
      : label;
  }
  if (typeof last === "number")
    return `${isTrack(name, path) ? "Track" : "Item"} ${last + 1}`;
  // Images and drawings also have an attribute with this name.
  if (name === "style" && (last === "width" || last === "height"))
    return `${inWords(last)} in style`;
  // A rule has the properties of its layer. Members of an object have names of their own.
  return name === "below" ? ownLabel(layer, last) : inWords(last);
}
/**
 * What a screen reader calls a field: what its label says, and more where the label alone does not
 * tell the parts of a layer apart.
 */
export function spokenName(given: string, layer: Layer): string {
  const part = partOfShorthand(given);
  if (part && ofAxis(part)) return `${labelOf(given, layer)} padding`;
  if (part)
    return `${spokenName(part.base, layer)}${upper(part.part).replace(/[A-Z]/g, (c) => " " + c.toLowerCase())}`;
  const { name, path } = splitName(given);
  if (!path.length) return ownName(layer, name);
  if (isLook(layer, given)) return labelOf(given, layer);
  const words = path.map((step, i) =>
    typeof step === "string"
      ? name === "below"
        ? ownName(layer, step)
        : inWords(step)
      : name === "below" && i === 0
        ? `rule ${step + 1}`
        : `${isTrack(name, path) ? "track" : "item"} ${step + 1}`,
  );
  const [first, ...rest] =
    name === "below" ? words : [ownName(layer, name), ...words];
  return [upper(first), ...rest.map(within)].join(" ");
}
function ownName(layer: Layer, name: string) {
  const label = ownLabel(layer, name);
  // Next to each other they are clear. Alone they are not.
  return isNox(layer) && /^padding[XY]$/.test(name)
    ? `${label} padding`
    : label;
}
/** A name in the middle of a sentence. An abbreviation stays as it is. */
export const within = (name: string) =>
  /^[A-Z][A-Z]/.test(name)
    ? name
    : name.slice(0, 1).toLowerCase() + name.slice(1);
/** The name of a field as a part of a longer one. */
export const spokenWithin = (given: string, layer: Layer) =>
  within(spokenName(given, layer));
