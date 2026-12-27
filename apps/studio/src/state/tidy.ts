import {
  themeTokens,
  type ThemeTokenKind,
} from "../../../../src/primitives/tokens";
import {
  infoOf,
  type Layer,
  type NodeCommand,
  type PropField,
  type Property,
  type Scalar,
} from "../../../../tooling/catalog";
import { valid } from "../source/value";
import { isPrimitive, sourceName, toSource } from "./html";
import { attributesOf } from "./lint";
import { splitName } from "./parts";
import { borderOf, joinBorder } from "./shorthand";
import { childrenOf, parentOf, subtreeEnd } from "./tree";

/*
 * Finds values that somebody put in the quick way and that the project has a better place for. It
 * only reads: what comes of a finding is an ordinary edit, or a request to the assistant.
 */

/**
 * - `token`: a raw value where the property takes a token, and one is equal or near.
 * - `property`: a member of `style` that the component has a property for.
 * - `default`: a value that applies anyway.
 * - `class`: a member of `style` that a class of the element says as well. What a class could say
 *   that the element does not have yet, such as a utility, would be another suggestion of this kind.
 * - `wrapper`: a container that does nothing.
 * - `repeat`: the same raw value or `style` on several layers.
 */
export type FindingKind =
  | "token"
  | "property"
  | "default"
  | "class"
  | "wrapper"
  | "repeat";
/** What the screen shows after a finding is applied. */
export type Look =
  | "same"
  /** A length is so much larger, or smaller. */
  | { px: number }
  /** Another color, both as `#rrggbb`. */
  | { from: string; to: string }
  /** It should be the same, but something that this cannot see decides. */
  | { check: string };
export type Finding = {
  kind: FindingKind;
  /** One layer, or all that have the same. */
  layers: string[];
  /** As the fields of the layer are called. Empty for a wrapper. */
  property: string;
  /** What the file has. */
  has: string;
  /** What it could have instead. */
  to?: string;
  /** What does it. Without any, somebody has to decide. */
  commands: NodeCommand[];
  look: Look;
  note?: string;
};
/** Whether it can be applied without anybody looking at it. */
export const isExact = ({ look, commands }: Finding) =>
  look === "same" && commands.length > 0;

export type Channels = { r: number; g: number; b: number; a: number };
export type Context = {
  /** What a token is in the screen now, in pixels. */
  px(kind: ThemeTokenKind, token: string): number | undefined;
  /** A token of the kind `color`, or a color in CSS. */
  color(value: string): Channels | undefined;
  /** What the classes of an element say, with the names of CSS. The last one counts. */
  declared?(layer: Layer): readonly { name: string; value: string }[];
};

const hex = ({ r, g, b, a }: Channels) =>
  "#" +
  [r, g, b, ...(a < 1 ? [a * 255] : [])]
    .map((part) => Math.round(part).toString(16).padStart(2, "0"))
    .join("");
/** Reads the ways to write a color that need no browser. */
export function readColor(css: string): Channels | undefined {
  const [, digits] = /^#([\da-f]{3,8})$/i.exec(css) ?? [];
  if (digits && [3, 4, 6, 8].includes(digits.length)) {
    const parts =
      digits.length < 5 ? [...digits].map((d) => d + d) : digits.match(/../g)!;
    const [r, g, b, a = 255] = parts.map((p) => parseInt(p, 16));
    return { r, g, b, a: a / 255 };
  }
  const [, numbers] = /^rgba?\(([\d.\s,/%]+)\)$/i.exec(css) ?? [];
  if (!numbers) return;
  const parts = numbers.match(/[\d.]+%?/g) ?? [];
  if (parts.length < 3 || parts.length > 4) return;
  const [r, g, b, a = 1] = parts.map((part, i) =>
    part.endsWith("%")
      ? (parseFloat(part) / 100) * (i < 3 ? 255 : 1)
      : Number(part),
  );
  return { r, g, b, a };
}
/** How different two colors look, in Oklab. Next to each other, 0.02 can just be seen. */
export function colorDistance(a: Channels, b: Channels) {
  const lab = ({ r, g, b }: Channels) => {
    const [R, G, B] = [r, g, b].map((c) => {
      const v = c / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  };
  const [x, y] = [lab(a), lab(b)];
  return Math.hypot(...x.map((v, i) => v - y[i]), a.a - b.a);
}

/** How far a value may be from a token that somebody probably meant. */
const nearPx: Partial<Record<ThemeTokenKind, number>> = {
  space: 3,
  radius: 3,
  fontSize: 1,
  iconSize: 2,
};
const NEAR_SHARE = 0.25;
const NEAR_COLOR = 0.03;
/** What each color is for. One that only looks the same would be wrong in the other theme. */
const roles = {
  fill: [
    ..."canvas surface raised field selected".split(" "),
    ..."brand success danger".split(" "),
  ],
  line: ["line", "line-strong", "brand", "success", "danger"],
  text: [
    ..."text value muted subtle".split(" "),
    ..."brand success danger".split(" "),
  ],
};
const plain = (name: string) => name.replace(/^style\//, "");
const roleOf = (layer: Layer, name: string) =>
  /^(background|placeholder)/.test(plain(name))
    ? roles.fill
    : /^border/.test(plain(name)) || layer.name === "Divider"
      ? roles.line
      : roles.text;

type Match =
  | { token: string; look: Look; ties: string[] }
  /** Several tokens have this value, and only their meaning tells them apart. */
  | { equal: string[] };
const pixelsOf = (value: Scalar | undefined) => {
  if (typeof value === "number") return value;
  const [, digits] = /^(\d*\.?\d+)px$/.exec(String(value ?? "")) ?? [];
  return digits === undefined ? undefined : Number(digits);
};
const cssOf = (kind: ThemeTokenKind): Readonly<Record<string, string>> =>
  themeTokens[kind];

/** The token that a raw value stands for, or nothing if none comes near. */
function match(
  { px, color }: Context,
  kind: ThemeTokenKind,
  value: Scalar,
  role: readonly string[],
  /** How often the file has a token already. */
  used: (token: string) => number,
): Match | undefined {
  const css = cssOf(kind);
  if (Object.hasOwn(css, String(value))) return;
  const names = Object.keys(css);
  // Its variable, which is the same in every theme.
  const own = names.find((name) => css[name] === value);
  if (own) return { token: own, look: "same", ties: [] };
  if (kind === "color") {
    const mine =
      typeof value === "string" && !/var\(|current|inherit/i.test(value)
        ? color(value)
        : undefined;
    // Nothing to see is no color of the theme.
    if (!mine?.a) return;
    const all = names
      .filter((name) => role.includes(name))
      .flatMap((name) => {
        const theirs = color(name);
        return theirs
          ? [{ name, hex: hex(theirs), distance: colorDistance(mine, theirs) }]
          : [];
      })
      .sort((a, b) => a.distance - b.distance);
    const equal = all.filter((t) => t.hex === hex(mine));
    if (equal.length > 1) return { equal: equal.map((t) => t.name) };
    if (equal.length) return { token: equal[0].name, look: "same", ties: [] };
    const [best] = all;
    return best && best.distance <= NEAR_COLOR
      ? {
          token: best.name,
          look: { from: hex(mine), to: best.hex },
          ties: all
            .slice(1)
            .filter((t) => t.distance - best.distance < 0.005)
            .map((t) => t.name),
        }
      : undefined;
  }
  const mine = pixelsOf(value);
  if (!mine || mine < 0) return;
  const all = names.flatMap((name) => {
    const theirs = px(kind, name);
    return theirs === undefined ? [] : [{ name, by: theirs - mine }];
  });
  const equal = all.filter((t) => !t.by);
  if (equal.length > 1) return { equal: equal.map((t) => t.name) };
  if (equal.length) return { token: equal[0].name, look: "same", ties: [] };
  const limit = Math.min(nearPx[kind] ?? 0, mine * NEAR_SHARE);
  // Of two that are as near, what the file uses already, and otherwise the larger one.
  const near = all
    .filter((t) => Math.abs(t.by) <= limit)
    .sort(
      (a, b) =>
        Math.abs(a.by) - Math.abs(b.by) ||
        used(b.name) - used(a.name) ||
        b.by - a.by,
    );
  const [best] = near;
  return (
    best && {
      token: best.name,
      look: { px: best.by },
      ties: near
        .filter((t) => t !== best && Math.abs(t.by) === Math.abs(best.by))
        .map((t) => t.name),
    }
  );
}

const fieldOf = (layer: Layer | undefined, name: string) =>
  layer?.fields.find((f) => f.name === name);
/** Whether the file says something about a property, with a value or with code. */
const isSet = (layer: Layer | undefined, name: string) => {
  const field = fieldOf(layer, name);
  return (
    !!field &&
    (field.value !== undefined ||
      !!field.parts ||
      (field.locked !== undefined && !field.unlock))
  );
};
/** A value that is there as a literal, and not as a class or as code. */
const literal = (field: Property) =>
  field.value !== undefined &&
  field.utility === undefined &&
  (field.locked === undefined || !!field.unlock);

function write(
  layer: Layer,
  name: string,
  value: Scalar | undefined,
): NodeCommand {
  const { name: own, path } = splitName(sourceName(layer, name));
  const at = { id: layer.id, name: own, ...(path.length && { path }) };
  return value === undefined
    ? { type: "unset", ...at }
    : { type: "set", ...at, value: toSource(layer, name, value) };
}
const told = (value: Scalar) =>
  typeof value === "number" ? String(value) : `"${value}"`;

const boxes =
  "Box Stack Grid GridItem Layer LayerItem AspectRatio Container".split(" ");
const sizes = "width height minWidth maxWidth minHeight maxHeight".split(" ");
const items = { flexGrow: "grow", flexShrink: "shrink" };
const same = (...names: string[]) =>
  Object.fromEntries(names.map((name) => [name, name]));
const box: Readonly<Record<string, string>> = {
  ...same("padding", "paddingTop", "paddingRight"),
  ...same("paddingBottom", "paddingLeft", "border", "color", "overflow"),
  ...same("background", ...sizes),
  ...{ backgroundColor: "background", borderRadius: "radius", ...items },
};
const gaps = same("gap", "rowGap", "columnGap");
/** The property that says the same as a member of `style`. */
const properties: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  ...Object.fromEntries(boxes.map((name) => [name, box])),
  Stack: {
    ...{ ...box, ...gaps, alignItems: "align", justifyContent: "justify" },
    ...{ flexWrap: "wrap", flexDirection: "direction" },
  },
  Grid: { ...box, ...gaps, alignItems: "align" },
  Text: {
    ...{ ...same("color", ...sizes), ...items, fontSize: "size" },
    ...{ fontWeight: "weight", textAlign: "align" },
  },
  Image: { ...same(...sizes), ...items, borderRadius: "radius" },
  Icon: same("color"),
};
const weights: Readonly<Record<string, string>> = {
  ...{ normal: "regular", bold: "bold" },
  ...{ 400: "regular", 500: "medium", 600: "semibold", 700: "bold" },
};
const translated = (member: string, value: Scalar): Scalar | undefined =>
  member === "fontWeight"
    ? weights[String(value)]
    : member === "flexWrap"
      ? value === "wrap" || undefined
      : value;

/** The lengths and colors that two members of `style` both decide. */
const groups = [
  /^padding/,
  /^background/,
  /^border.*Radius$/,
  /^border(?!.*Radius)/,
  /gap$/i,
  /^flex(Grow|Shrink|Basis)?$/,
  /^overflow/,
];
const alone =
  /^(padding|border)(Top|Right|Bottom|Left)|^(row|column)Gap$|^flex./;
const overlaps = (a: string, b: string) =>
  a !== b &&
  !(alone.test(a) && alone.test(b)) &&
  groups.some((group) => group.test(a) && group.test(b));

/** Why a property may not look like the member of `style` that it takes the place of. */
function doubtOf(
  layers: readonly Layer[],
  layer: Layer,
  member: string,
  target: string,
  value: Scalar,
): string | undefined {
  const { name } = layer;
  if (isSet(layer, "className"))
    return "a class of the element can win over a property";
  const members = layer.fields
    .filter((f) => f.name.startsWith("style/"))
    .filter((f) => f.value !== undefined || f.locked !== undefined || f.parts)
    .map((f) => plain(f.name));
  if (members.some((m) => /^\d+$/.test(m)))
    return "code adds more to this style";
  const other = members.find((m) => overlaps(m, member));
  if (other) return `the style also has ${other}`;
  const wins =
    target === "padding"
      ? /^padding./
      : target === "gap"
        ? /^(row|column)Gap$/
        : undefined;
  const winner = layer.fields.find(
    (f) => wins?.test(f.name) && isSet(layer, f.name),
  );
  if (winner) return `${winner.name} would win over ${target}`;
  if (fieldOf(layer, target)?.responsive && isSet(layer, "below"))
    return "the rules for narrow widths would apply again";
  if (target === "direction")
    return "what is inside takes its size from the direction";
  if (member === "backgroundColor" && isSet(layer, target))
    return "the property has another background";
  if (name === "GridItem" && target === "minWidth")
    return "a GridItem has a minimum of its own";
  if (name === "Container" && target === "maxWidth")
    return "the property leaves the gutters out";
  if (name === "Text" && [...sizes, "align"].includes(target))
    return "a Text with this property is a block";
  if (target !== "width" && target !== "height") return;
  if (name === "Image") return "the image takes it as an attribute";
  if (isSet(layer, target)) return `the property ${target} has another value`;
  if (pixelsOf(value) === undefined) return;
  // A fixed size of a property does not give way in the direction of the Stack around it.
  const parent = parentOf(layers, layer.id);
  const flows = parent?.html || (parent && infoOf(parent.name));
  if (!parent || !flows || layer.prop !== undefined)
    return "a fixed size does not shrink in a row";
  if (parent.name !== "Stack") return;
  const direction = fieldOf(parent, "direction");
  const main = direction?.value === "row" ? "width" : "height";
  return isSet(parent, "below") ||
    (direction?.locked !== undefined && !direction.unlock) ||
    main === target
    ? "a fixed size does not shrink"
    : undefined;
}

/** Without a class for them, these fall back to what the browser does, and a class of the app wins. */
const unsaid = ["gap", "align", "justify"];

/** What is wrapped by a container that has no property and holds nothing else. */
function onlyChild(source: string, layers: readonly Layer[], layer: Layer) {
  if (layer.name !== "Stack" && layer.name !== "Box") return;
  if (!isPrimitive(layer) || layer.index === undefined) return;
  if (!/^<\s*[\w.$]+\s*>$/.test(layer.opening)) return;
  const [child, ...more] = childrenOf(layers, layer.id);
  if (!child || more.length || child.placement) return;
  const inner = source.slice(layer.start + layer.opening.length, layer.end);
  const rest =
    inner.slice(0, child.start - layer.start - layer.opening.length) +
    inner.slice(child.end - layer.start - layer.opening.length);
  return /^\s*<\/[\w.$]+\s*>$/.test(rest) ? child : undefined;
}
const placed = [
  ...[...sizes, "overflow", "grow", "shrink", "basis"],
  ...["alignSelf", "justifySelf"],
];
/** A block in a column is where its wrapper was. Anything else can depend on it. */
function wrapperLook(
  layers: readonly Layer[],
  layer: Layer,
  child: Layer,
): Look {
  const parent = parentOf(layers, layer.id);
  const block = ["Stack", "Box", "Grid"].includes(child.name);
  const free = !placed.some((name) => isSet(child, name));
  const plainly = !isSet(child, "className") && !isSet(child, "style");
  const column =
    !!parent &&
    isPrimitive(parent) &&
    !isSet(parent, "className") &&
    (parent.name === "Box" ||
      (parent.name === "Stack" &&
        !isSet(parent, "below") &&
        fieldOf(parent, "direction")?.value !== "row" &&
        fieldOf(parent, "direction")?.locked === undefined));
  return isPrimitive(child) && block && free && plainly && column
    ? "same"
    : { check: "what is inside is laid out by the parent then" };
}

const REPEATED = 3;
/** Everything untidy in a file, in the order of its layers. */
export function findUntidy(
  source: string,
  layers: readonly Layer[],
  context: Context,
): Finding[] {
  // The text and the layers arrive separately and can differ briefly.
  if (layers.some((l) => !source.startsWith(l.opening, l.start))) return [];
  const found: Finding[] = [];
  /** Raw values that no token comes near, by what they are. */
  const loose = new Map<string, { layer: Layer; name: string }[]>();
  const styles = new Map<string, Layer[]>();
  const counts = new Map<string, number>();
  for (const { fields } of layers)
    for (const { tokens, value } of fields)
      if (tokens && value !== undefined) {
        const key = `${tokens} ${value}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
  const tokenOf = (layer: Layer, name: string, spec: PropField, v: Scalar) => {
    const { tokens } = spec;
    // A basis is a size, which is no distance between things.
    if (!tokens || tokens === "font" || name === "basis") return;
    const used = (token: string) => counts.get(`${tokens} ${token}`) ?? 0;
    const role = roleOf(layer, name);
    if (!/^border$/.test(plain(name)))
      return match(context, tokens, v, role, used);
    const border = borderOf(v);
    const at =
      border?.color && match(context, tokens, border.color, role, used);
    if (!border || !at || "equal" in at) return at || undefined;
    const whole = joinBorder({ ...border, color: at.token }, true);
    // A line in another style keeps its width, with the variable of the color.
    return { ...at, token: whole };
  };
  const wrappers = new Set<string>();

  for (const layer of layers) {
    const { id } = layer;
    const one = { layers: [id] };
    const nox = !!infoOf(layer.name) && !layer.html && !layer.local;
    const own = nox && !layer.external && !layer.fragment;
    const moves =
      own && isPrimitive(layer) ? properties[layer.name] : undefined;
    const declared = context.declared?.(layer) ?? [];
    let left = 0;
    for (const field of layer.fields) {
      if (!literal(field)) continue;
      const { name } = field;
      const value = field.value!;
      const inStyle = name.startsWith("style/");
      const member = plain(name);
      const target = inStyle ? moves?.[member] : undefined;
      const spec = target ? infoOf(layer.name)?.props[target] : undefined;
      const into = spec && translated(member, value);

      const said = declared.filter((d) => d.name === cssName(member)).at(-1);
      if (
        (inStyle || layer.html) &&
        said?.value === (typeof value === "number" ? `${value}px` : value)
      ) {
        found.push({
          ...{ kind: "class", ...one, property: name, has: told(value) },
          ...{
            to: "the class says it",
            commands: [write(layer, name, undefined)],
          },
          look: { check: "another rule can win over the class" },
        });
        continue;
      }
      if (
        target &&
        spec &&
        into !== undefined &&
        fieldOf(layer, target)?.locked === undefined &&
        valid(spec, into)
      ) {
        const doubt = doubtOf(layers, layer, member, target, value);
        const token = tokenOf(layer, target, spec, into);
        const equal =
          token && "token" in token && token.look === "same"
            ? token.token
            : undefined;
        const clear = write(layer, name, undefined);
        found.push({
          ...{ kind: "property", ...one, property: name, has: told(value) },
          to: `${target}=${told(equal ?? into)}`,
          commands: [write(layer, target, equal ?? into), clear],
          look: doubt ? { check: doubt } : "same",
        });
        if (!doubt && token && "token" in token && token.look !== "same")
          found.push(
            tokenFinding(layer, target, into, token, [
              write(layer, target, token.token),
              clear,
            ]),
          );
        continue;
      }
      if (inStyle) left++;
      if (
        own &&
        !inStyle &&
        field.default !== undefined &&
        value === field.default &&
        !field.required
      ) {
        found.push({
          ...{ kind: "default", ...one, property: name, has: told(value) },
          ...{ to: "nothing, it is the default" },
          commands: [write(layer, name, undefined)],
          look:
            unsaid.includes(name) && isSet(layer, "className")
              ? { check: "a class of the element can have another value" }
              : "same",
        });
        continue;
      }
      const token = tokenOf(layer, name, field, value);
      if (token && "token" in token) {
        found.push(
          tokenFinding(layer, name, value, token, [
            write(layer, name, token.token),
          ]),
        );
        continue;
      }
      if (token) {
        found.push({
          ...{ kind: "token", ...one, property: name, has: told(value) },
          to: `one of ${token.equal.join(", ")}`,
          ...{ commands: [], look: "same" },
          note: "They look the same now. Their meaning decides.",
        });
        continue;
      }
      if (!field.tokens || !isRaw(field, value) || name === "basis") continue;
      const key = `${field.tokens} ${value}`;
      loose.set(key, [...(loose.get(key) ?? []), { layer, name }]);
    }

    const child = own && onlyChild(source, layers, layer);
    if (child) {
      const around = parentOf(layers, id);
      // One at a time, or neither would know what the other one leaves.
      if (!around || !wrappers.has(around.id)) {
        wrappers.add(id);
        found.push({
          ...{ kind: "wrapper", ...one, property: "", has: `<${layer.name}>` },
          ...{ to: "only what is inside", commands: [{ type: "unwrap", id }] },
          look: wrapperLook(layers, layer, child),
        });
      }
    }
    const style = attributesOf(layer.opening).find((a) => a.name === "style");
    if (style?.text && (!moves || left)) {
      const text = style.text.replace(/,?\s+/g, " ");
      // With one member it is only a value.
      if (/^\{\s*\{.*:.*[,\s].*:/s.test(style.text))
        styles.set(text, [...(styles.get(text) ?? []), layer]);
    }
  }

  const repeated = (
    layers: readonly Layer[],
    property: string,
    has: string,
  ): Finding => ({
    ...{ kind: "repeat", layers: layers.map((l) => l.id), property, has },
    ...{ commands: [], look: { check: "it depends on what they become" } },
    note: `The same on ${layers.length} layers. It could be a token, a class or a component.`,
  });
  for (const uses of loose.values()) {
    const at = [...new Set(uses.map((u) => u.layer))];
    if (at.length < REPEATED) continue;
    const names = [...new Set(uses.map((u) => u.name))].join(", ");
    const { layer, name } = uses[0];
    found.push(repeated(at, names, told(fieldOf(layer, name)!.value!)));
  }
  for (const [text, at] of styles)
    if (at.length > 1)
      found.push(repeated(at, "style", text.replace(/^\{\s*|\s*\}$/g, "")));
  const order = new Map(layers.map((l, i) => [l.id, i]));
  return found.sort(
    (a, b) => order.get(a.layers[0])! - order.get(b.layers[0])!,
  );
}
const cssName = (name: string) =>
  name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const isRaw = (field: Property, value: Scalar) =>
  field.tokens === "color"
    ? typeof value === "string" && !!readColor(value)?.a
    : !!pixelsOf(value);
function tokenFinding(
  layer: Layer,
  name: string,
  value: Scalar,
  { token, look, ties }: Extract<Match, { token: string }>,
  commands: NodeCommand[],
): Finding {
  const raw =
    look === "same" && typeof value === "string" && /^#|^rgb/.test(value);
  const note = ties.length
    ? `${ties.join(" and ")} ${ties.length > 1 ? "are" : "is"} as near.`
    : raw
      ? "It follows light and dark then."
      : undefined;
  return {
    ...{ kind: "token", layers: [layer.id], property: name, has: told(value) },
    ...{ to: told(token), commands, look, ...(note && { note }) },
  };
}

/** The findings about some layers and what is inside of them. All of them without any layer. */
export function findingsIn(
  findings: readonly Finding[],
  layers: readonly Layer[],
  selection: readonly string[],
): readonly Finding[] {
  if (!selection.length) return findings;
  const inside = new Set(
    selection.flatMap((id) => {
      const at = layers.findIndex((l) => l.id === id);
      return at < 0
        ? []
        : layers.slice(at, subtreeEnd(layers, at)).map((l) => l.id);
    }),
  );
  return findings.filter((f) => f.layers.some((id) => inside.has(id)));
}
/** One command for each thing that several findings change. The last one counts. */
export function commandsOf(findings: readonly Finding[]): NodeCommand[] {
  const all = new Map<string, NodeCommand>();
  for (const command of findings.flatMap((f) => f.commands)) {
    const { id, name, path } = command as { id: string } & Partial<
      Extract<NodeCommand, { type: "set" }>
    >;
    all.set(JSON.stringify([id, name, path]), command);
  }
  return [...all.values()];
}
/** What the screen shows afterwards, in a few words. */
export function lookText({ look }: Finding) {
  if (look === "same") return "";
  if ("px" in look)
    return `${Math.abs(look.px)} px ${look.px > 0 ? "more" : "less"}`;
  return "from" in look ? `${look.from} → ${look.to}` : look.check;
}
