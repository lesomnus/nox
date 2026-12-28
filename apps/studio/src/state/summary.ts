import {
  nameAttribute,
  type Layer,
  type NodeCommand,
} from "../../../../tooling/catalog";
import { labelOf } from "../inspector/sections";
import { partName } from "./parts";

const LONGEST = 60;
const short = (name: string) => name.slice(0, LONGEST);
const nameOf = (layer: Layer | undefined) =>
  short(
    String(
      layer?.fields.find((f) => f.name === nameAttribute)?.value ||
        layer?.name ||
        "a layer",
    ),
  );
/** A label in the middle of a sentence. `URL` stays as it is. */
const inside = (label: string) =>
  /^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label;

type Named = Extract<NodeCommand, { type: "set" | "unset" | "list" }>;
const isProperty = (command: NodeCommand): command is Named =>
  ["set", "unset", "list"].includes(command.type);
type Classes = Extract<NodeCommand, { type: "class" }>;
/** What comes, what goes, and what takes the place of what, each as a list of classes. */
function classWords({ add = [], remove = [] }: Classes) {
  // One that is in both only tells where the others go.
  const comes = add.filter((name) => !remove.includes(name));
  const goes = remove.filter((name) => !add.includes(name));
  return { comes: comes.join(" "), goes: goes.join(" ") };
}
function doneTo(command: Classes) {
  const { comes, goes } = classWords(command);
  if (comes && goes) return `Change class ${goes} to ${comes} on`;
  if (comes) return `Add class ${comes} to`;
  return goes ? `Remove class ${goes} from` : "Change classes of";
}

/** What a command changes, in the words of the inspector. */
function property({ name, path = [] }: Named, layer: Layer | undefined) {
  // The pieces of a text between other elements are `content.0` and so on.
  const own = name.replace(/^content\.\d+$/, "content");
  if (!layer) return own;
  const last = path.at(-1);
  // A value inside a list or an object says little without what it is in.
  const around = path.length ? `${inside(labelOf(own, layer))}, ` : "";
  return (
    around +
    inside(
      typeof last === "number" && name === "below"
        ? `rule ${last + 1}`
        : labelOf(partName(own, ...path), layer),
    )
  );
}

/** What each command sets, to be read and done again by hand. */
export const itemize = (
  commands: readonly NodeCommand[],
  layers: readonly Layer[],
) =>
  commands.map((c) => {
    const layer = layers.find((l) => l.id === c.id);
    if (c.type === "class") {
      const { comes, goes } = classWords(c);
      return {
        what: `${nameOf(layer)}, classes`,
        value: [comes && `add ${comes}`, goes && `remove ${goes}`]
          .filter(Boolean)
          .join(", "),
      };
    }
    if (!isProperty(c)) return { what: nameOf(layer) };
    const what = `${nameOf(layer)}, ${property(c, layer)}`;
    if (c.type === "list") return { what };
    return { what, value: c.type === "set" ? String(c.value) : "(reset)" };
  });

/**
 * What a person reads in the history about commands that come without words of their own.
 * `itemName` tells what the menu calls something that is inserted.
 */
export function summarize(
  commands: readonly NodeCommand[],
  layers: readonly Layer[],
  itemName: (name: string) => string,
): string {
  const [first] = commands;
  if (!first) return "Change nothing";
  const ids = [...new Set(commands.map((c) => c.id))];
  const layer = layers.find((l) => l.id === first.id);
  const it = ids.length > 1 ? `${ids.length} layers` : nameOf(layer);
  const alike = commands.every(
    (c) =>
      c.type === first.type &&
      (!isProperty(c) ||
        !isProperty(first) ||
        property(c, layer) === property(first, layer)),
  );
  if (!alike) {
    if (commands.every((c) => isProperty(c) || c.type === "class"))
      return `Change ${it}`;
    // How a copy is put somewhere else.
    if (commands.every((c) => c.type === "duplicate" || c.type === "reparent"))
      return `Copy ${it}`;
    return `Change ${commands.length} things`;
  }
  switch (first.type) {
    case "set":
    case "unset": {
      const what = property(first, layer);
      if (first.type === "unset") return `Reset ${what} on ${it}`;
      return what === "text" ? `Change text of ${it}` : `Set ${what} on ${it}`;
    }
    case "class": {
      const said = new Set((commands as Classes[]).map(doneTo));
      return `${said.size > 1 ? "Change classes of" : [...said][0]} ${it}`;
    }
    case "list":
      return `Change ${property(first, layer)} of ${it}`;
    case "insert":
      return `Insert ${itemName(first.name)}`;
    case "wrap":
      return `Wrap ${it} in ${itemName(first.name)}`;
    case "unwrap":
      return `Unwrap ${it}`;
    case "extract":
      return `Create component ${first.name}`;
    case "expose":
      return `Make ${first.as} a property`;
    case "retag":
      return `Change ${it} to ${itemName(first.name)}`;
    case "paste":
      return "Paste";
    case "duplicate":
      return `Duplicate ${it}`;
    case "remove":
      return `Remove ${it}`;
    default:
      return `Move ${it}`;
  }
}
