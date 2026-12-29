// What the agent does, in the words of somebody who does not read code.

import type { StepGroup } from "../src/client/chat";
import type { Permissions } from "../src/client/protocol";
import type { WireModel } from "../../../tooling/catalog";
import { listed, moves, type Answer } from "./prompt";

const list = (items: string[]) =>
  items.length > 1
    ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`
    : (items[0] ?? "");
const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];

type Allowed = Pick<Permissions, "operations" | "code" | "imports"> & {
  targets: {
    path?: string;
    components?: string[] | null;
    functions?: string[];
    jsx?: string[];
  }[];
};

/**
 * What a request for more permissions is about, such as “changes to PlanCard”, without what the
 * task may do already.
 */
export function askedFor(input: unknown, allowed?: Allowed) {
  const { targets, operations, code, imports } = (input ?? {}) as Record<
    string,
    unknown
  >;
  const places = (Array.isArray(targets) ? targets : []).flatMap((target) => {
    const { path, components, functions, jsx } = target ?? {};
    const parts = [components, functions, jsx].flatMap(texts);
    const known = (allowed?.targets ?? []).filter((t) => t.path === path);
    const partsOf = (t: (typeof known)[number]) =>
      [t.components, t.functions, t.jsx].flatMap(texts);
    if (known.some((t) => !partsOf(t).length)) return [];
    if (parts.length) {
      const old = known.flatMap(partsOf);
      return parts.filter((part) => !old.includes(part));
    }
    return typeof path === "string" ? [path.split("/").at(-1)!] : [];
  });
  const more = (wanted: unknown, old: readonly string[] = []) =>
    texts(wanted).filter((w) => !old.includes(w));
  const kinds = more(code, allowed?.code);
  const modules = allowed?.imports.includes("*")
    ? []
    : more(imports, allowed?.imports);
  const wanted = [
    ...(places.length ? [`changes to ${list([...new Set(places)])}`] : []),
    ...(more(operations, allowed?.operations).length
      ? ["changes to layout and text"]
      : []),
    ...(kinds.includes("jsx") ? ["custom elements"] : []),
    ...(kinds.includes("logic") ? ["interactive behavior"] : []),
    ...(modules.length
      ? [`imports from ${modules.includes("*") ? "any module" : list(modules)}`]
      : []),
  ];
  return list(wanted) || "more changes";
}

type Known = {
  id: string;
  name: string;
  label?: string;
  depth: number;
  /** Its place among its siblings and the texts between them, if that was told. */
  index?: number;
  /** Has the texts between its children as `content.0`, by their place. */
  fields?: readonly { name: string; value?: unknown; locked?: string }[];
};
type Read = { revision: string; model: WireModel };

const order = ({ id }: Known) => Number(id.slice(1));

/** The layers of every version that the agent can name, so that a step can say which one it means. */
export class Layers {
  private versions = new Map<string, Known[]>();

  /** Files as the edit server has them, which know what their layers show. */
  learn(files: readonly Read[]) {
    for (const { revision, model } of files)
      this.versions.set(revision, model.layers as Known[]);
  }

  /** What a tool returned. It has less, but it is there at once. `from` is what an edit began with. */
  hear(result: string, from?: unknown) {
    try {
      const answer: Answer = JSON.parse(result);
      for (const file of answer.files ?? [answer]) this.take(file, from);
    } catch {
      // Not every tool returns JSON with layers.
    }
  }

  private take(answer: Answer, from: unknown) {
    const { revision, layers } = answer;
    if (typeof revision !== "string" || !Array.isArray(layers)) return;
    if (this.versions.has(revision)) return;
    const told = layers
      .flatMap(listed)
      .map(({ id, name, depth = 0, properties = {} }): Known => {
        const { content, label, title, "aria-label": aria } = properties;
        const said = content ?? label ?? title ?? aria;
        return {
          id,
          name,
          depth,
          ...(typeof said === "string" && { label: said }),
        };
      });
    if (from === undefined) return void this.versions.set(revision, told);
    // An edit tells only what it changed.
    const moved = moves(answer);
    const now = this.of(from).flatMap((layer) => {
      const id = moved(layer.id);
      return id ? [{ ...layer, id }] : [];
    });
    for (const layer of told) {
      const at = now.findIndex((l) => l.id === layer.id);
      const next = now.findIndex(
        (l) => l.id[0] === layer.id[0] && order(l) > order(layer),
      );
      if (at >= 0) now[at] = layer;
      else now.splice(next < 0 ? now.length : next, 0, layer);
    }
    this.versions.set(revision, now);
  }

  of(revision: unknown): readonly Known[] {
    return this.versions.get(String(revision)) ?? [];
  }
}

const cut = (value: string, length: number) => {
  const line = value.trim().replace(/\s+/g, " ");
  return line.length > length
    ? line.slice(0, length - 1).trimEnd() + "…"
    : line;
};
const code = (value: unknown) => `\`${value}\``;

/** Several elements of a kind, such as “12 section headings”. */
function several(count: number | "the", name: string) {
  if (!/^[A-Z]\w*$/.test(name)) return `${count} ${name} elements`;
  const words = name.replace(/(?<=[a-z\d])(?=[A-Z])/g, " ").toLowerCase();
  const many = /(?:s|x|ch|sh)$/.test(words)
    ? `${words}es`
    : /[^aeiou]y$/.test(words)
      ? `${words.slice(0, -1)}ies`
      : `${words}s`;
  return `${count} ${many}`;
}

/** A value as somebody would say it, never as an object. */
export function said(value: unknown): string {
  if (Array.isArray(value))
    return value.map(said).join(value.some(isObject) ? "; " : " ");
  if (isObject(value))
    return Object.entries(value)
      .map(([name, inner]) => `${name} ${said(inner)}`)
      .join(", ");
  return String(value);
}
const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** What a rule for narrow widths does, such as “below 600: column, gap 8”. */
function rule(value: Record<string, unknown>) {
  const { width, direction, ...rest } = value;
  const parts = [
    ...(direction === undefined ? [] : [String(direction)]),
    ...(Object.keys(rest).length ? [said(rest)] : []),
  ];
  return `below ${width}: ${parts.join(", ") || "as it was"}`;
}
const rules = (value: unknown): string | undefined => {
  const all = Array.isArray(value) ? value : [value];
  return all.length && all.every((r) => isObject(r) && "width" in r)
    ? all.map(rule).join("; ")
    : undefined;
};

/** The value of a literal in code, if it is one. */
function literal(source: unknown): unknown {
  const text = String(source).trim();
  try {
    return JSON.parse(
      text
        .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":')
        .replace(/,(\s*[}\]])/g, "$1"),
    );
  } catch {
    return undefined;
  }
}

/** Everything inside of a layer. */
function insideOf(layers: readonly Known[], layer: Known) {
  const from = layers.indexOf(layer) + 1;
  const end = layers.findIndex((l, i) => i >= from && l.depth <= layer.depth);
  return layers.slice(from, end < 0 ? undefined : end);
}
const childrenOf = (layers: readonly Known[], parent: Known) =>
  insideOf(layers, parent).filter((l) => l.depth === parent.depth + 1);

/** The place of a layer that moves among its siblings, by what comes after it there. */
function placeIn(
  layers: readonly Known[],
  parent: Known,
  layer: Known,
  index: unknown,
) {
  const { name } = parent;
  if (typeof index !== "number") return `to the end of ${name}`;
  const texts = (parent.fields ?? []).flatMap((field) => {
    const { value, locked } = field;
    const [, at] = /^content\.(\d+)$/.exec(field.name) ?? [];
    const text = String(value ?? locked ?? "").trim();
    return at && text
      ? [{ at: Number(at), what: `the text “${cut(text, 32)}”` }]
      : [];
  });
  const others = childrenOf(layers, parent).flatMap((l) =>
    l.index === undefined || l === layer
      ? []
      : [
          {
            at: l.index,
            what: l.label ? `${l.name} “${cut(l.label, 32)}”` : l.name,
          },
        ],
  );
  const [next] = [...texts, ...others]
    .filter(({ at }) => at >= index)
    .sort((a, b) => a.at - b.at);
  return next ? `before ${next.what}` : `to another place in ${name}`;
}

type Command = Record<string, unknown> & { type?: string };
/** A step, and what it has in common with others that can be told together. */
type Step = {
  text: string;
  /** Properties of one element, which are one line. */
  sets?: { id: string; phrases: string[]; name: string; called: string };
  /** The same thing done to other elements of a kind. `n` is how many there are. */
  like?: {
    key: string;
    id: string;
    tell: (n: number, same: boolean) => string;
  };
  /** Names in a list, such as imports. */
  names?: { key: string; name: string; tell: (names: string) => string };
};

function stepOf(c: Command, layers: readonly Known[]): Step {
  const find = (id: unknown) => layers.find((l) => l.id === id);
  const called = (id: unknown) => {
    const layer = find(id);
    if (!layer) return "an element";
    if (layer.label) return `${layer.name} “${cut(layer.label, 32)}”`;
    if (layers.filter((l) => l.name === layer.name).length < 2)
      return layer.name;
    // One of several containers is known by the first text in it.
    const text = insideOf(layers, layer).find((l) => l.label)?.label;
    return text ? `${layer.name} with “${cut(text, 32)}”` : layer.name;
  };
  const id = String(c.id);
  const name = find(c.id)?.name ?? "element";
  const component = (value: unknown) =>
    typeof value === "string" ? value.split(/[.#]/).at(-1)! : "an element";

  /** Something that happens to the element as a whole. */
  const whole = (tell: (what: string) => string): Step => ({
    text: tell(called(c.id)),
    like: {
      key: `${c.type} ${name} ${tell("")}`,
      id,
      tell: (n) => tell(several(n, name)),
    },
  });
  const sets = (...phrases: string[]): Step => {
    const target = called(c.id);
    return {
      text: `${sentence(phrases)} on ${target}`,
      sets: { id, phrases, name, called: target },
    };
  };
  const added = (what: string): Step => {
    const parent = find(c.id);
    const children = parent ? childrenOf(layers, parent) : [];
    const before =
      typeof c.index === "number"
        ? children.filter((l, i) => (l.index ?? i) < Number(c.index)).at(-1)
        : undefined;
    const place = before ?? parent;
    const word = before ? "after" : "to";
    return {
      text: `Added ${what} ${word} ${called(place?.id)}`,
      like: {
        key: `add ${what} ${word} ${place?.name}`,
        id: place?.id ?? "",
        tell: (n, same) =>
          `Added ${several(n, what)} ${
            !place
              ? "to the screen"
              : same
                ? `${word} ${called(place.id)}`
                : before
                  ? `after ${several("the", place.name)}`
                  : `to ${several("the", place.name)}`
          }`,
      },
    };
  };
  const named = (
    key: string,
    item: unknown,
    tell: (names: string) => string,
  ): Step => ({
    text: tell(code(item)),
    names: { key, name: code(item), tell },
  });

  /** A property that gets a value, or a part of one. */
  const changed = (value: unknown): Step => {
    const path = Array.isArray(c.path) ? c.path : [];
    const part = path.filter((p) => typeof p === "string").at(-1);
    if (c.name === "content")
      return {
        text: `Changed the text of ${called(c.id)} to “${cut(said(value), 60)}”`,
      };
    if (c.name === "below") {
      const all = part === undefined ? rules(value) : undefined;
      if (all) return { text: `Changed ${called(c.id)} ${cut(all, 80)}` };
      if (part === "width")
        return {
          text: `Changed ${called(c.id)} to follow its rule below ${said(value)}`,
        };
      return sets(
        `Changed ${part ?? "the rules"} for narrow widths to ${cut(said(value), 60)}`,
      );
    }
    const property = part ?? c.name;
    if (property === "className") return sets("Changed the classes");
    if (value === true) return sets(`Turned on ${property}`);
    if (value === false) return sets(`Turned off ${property}`);
    return sets(`Changed ${property} to ${cut(said(value), 60)}`);
  };

  switch (c.type) {
    case "set":
      return changed(c.value);
    case "unset": {
      const path = Array.isArray(c.path) ? c.path : [];
      const part = path.filter((p) => typeof p === "string").at(-1);
      return sets(
        `Reset ${part ?? c.name}${part && c.name === "below" ? " for narrow widths" : ""}`,
      );
    }
    case "class": {
      const [add, remove] = [texts(c.add), texts(c.remove)];
      const named = (names: string[]) =>
        `${names.length > 1 ? "classes" : "class"} ${cut(names.join(" "), 60)}`;
      const comes = add.filter((name) => !remove.includes(name));
      const goes = remove.filter((name) => !add.includes(name));
      const phrases = [
        ...(comes.length ? [`Added ${named(comes)}`] : []),
        ...(goes.length ? [`Removed ${named(goes)}`] : []),
      ];
      return sets(...(phrases.length ? phrases : ["Changed the classes"]));
    }
    case "list": {
      const narrow = c.name === "below" && !(c.path as unknown[])?.length;
      if (c.op === "insert") {
        const all = narrow ? rules(c.value) : undefined;
        return all
          ? { text: `Changed ${called(c.id)} ${cut(all, 80)}` }
          : sets(`Added ${cut(said(c.value), 60)} to ${c.name}`);
      }
      const item = narrow ? "a rule for narrow widths" : `a part of ${c.name}`;
      return sets(`${c.op === "remove" ? "Removed" : "Moved"} ${item}`);
    }
    case "insert":
      return added(component(c.name));
    case "paste":
      return added(elementIn(c.source));
    case "insert_jsx":
      return added(elementIn(c.code));
    case "move":
      return whole((what) => `Moved ${what}`);
    case "reparent": {
      const [layer, around] = [find(c.id), find(c.parent)];
      // It is there already, and only its place changes.
      if (layer && around && childrenOf(layers, around).includes(layer)) {
        const place = placeIn(layers, around, layer, c.index);
        return { text: `Moved ${called(c.id)} ${place}` };
      }
      const parent = called(c.parent);
      return whole((what) => `Moved ${what} into ${parent}`);
    }
    case "wrap": {
      const more = c.to === undefined || c.to === c.id;
      return whole(
        (what) =>
          `Put ${component(c.name)} around ${what}${more ? "" : " and what follows"}`,
      );
    }
    case "unwrap":
      return whole((what) => `Removed ${what} and kept its content`);
    case "retag":
      return whole((what) => `Turned ${what} into ${component(c.name)}`);
    case "duplicate":
      return whole((what) => `Duplicated ${what}`);
    case "remove":
      return whole((what) => `Removed ${what}`);
    case "extract": {
      const more = c.to === undefined || c.to === c.id;
      return {
        text: `Made ${called(c.id)}${more ? "" : " and what follows"} a component, ${code(c.name)}`,
      };
    }
    case "expose": {
      const what = c.name === "content" ? "the text" : c.name;
      return {
        text: `Made ${what} of ${called(c.id)} a property of its component, ${code(c.as)}`,
      };
    }
    case "rule": {
      const where = c.query ? ` at ${c.query}` : "";
      return {
        text: c.name
          ? `Set ${c.name} of ${c.id}${where} to ${cut(said(c.value), 60)}`
          : `Added a rule for ${c.id}${where}`,
      };
    }
    case "renumber":
      return whole((what) => `Gave ${what} an ID of its own`);
    case "add_state":
      return named(
        `state ${c.component}`,
        c.name,
        (names) => `Added state ${names} to ${c.component}`,
      );
    case "add_function":
    case "add_const": {
      const place = c.component ?? "the file";
      const [, found] =
        /(?:const|let|function|class)\s+([\w$]+)/.exec(String(c.code)) ?? [];
      return found
        ? named(
            `code ${c.component}`,
            found,
            (names) => `Added ${names} to ${place}`,
          )
        : { text: `Added code to ${place}` };
    }
    case "remove_declaration":
      return named("undeclare", c.symbol, (names) => `Removed ${names}`);
    case "replace_declaration":
    case "replace_body":
      return named("rewrite", c.symbol, (names) => `Rewrote ${names}`);
    case "add_import":
      return named(
        `import ${c.module}`,
        c.alias ?? c.name,
        (names) => `Imported ${names} from ${c.module}`,
      );
    case "remove_import":
      return named(
        `drop ${c.module}`,
        c.alias ?? c.name,
        (names) => `Removed the import of ${names}`,
      );
    case "set_attribute": {
      const value = literal(c.code);
      return value === undefined || value === null
        ? sets(`Set ${c.name}`)
        : changed(value);
    }
    default:
      return {
        text: "Rewrote a part of the code",
        like: {
          key: "code",
          id: "",
          tell: (n) => `Rewrote ${n} parts of the code`,
        },
      };
  }
}

const elementIn = (source: unknown) =>
  String(source).match(/<([A-Za-z][\w.]*)/)?.[1] ?? "an element";

/** “Changed gap to lg, padding to xl and reset size”. */
function sentence(phrases: string[]) {
  let verb = "";
  const parts = phrases.map((phrase, index) => {
    const [, first, rest] = /^(\S+) (.*)$/s.exec(phrase)!;
    if (first === verb) return rest;
    verb = first;
    return index ? `${first.toLowerCase()} ${rest}` : phrase;
  });
  return list(parts);
}
const NAMES = 3;
const some = (names: string[]) =>
  list(
    names.length > NAMES + 1
      ? [...names.slice(0, NAMES), `${names.length - NAMES} more`]
      : names,
  );

/** The commands of an edit in the order in which they are told, without batches around them. */
const flat = (all: unknown): Command[] =>
  (Array.isArray(all) ? all : []).flatMap((c) =>
    isObject(c) && c.type === "batch"
      ? flat(c.commands)
      : [(isObject(c) ? c : {}) as Command],
  );

/** What an edit does, one line per command, and the same with everything alike told at once. */
export function describeEdit(input: unknown, layers: readonly Known[]) {
  const { commands } = (input ?? {}) as { commands?: unknown };
  const steps = flat(commands).map((c) => stepOf(c, layers));
  type Line = Step & { steps: number[] };
  // The properties of an element, wherever they are in the list.
  const lines: Line[] = [];
  steps.forEach((step, index) => {
    const { sets, names } = step;
    const last = lines.find((l) =>
      sets
        ? l.sets?.id === sets.id && sets.called !== "an element"
        : names && l.names?.key === names.key,
    );
    if (!last) return void lines.push({ ...step, steps: [index] });
    last.steps.push(index);
    if (sets && last.sets)
      last.sets = {
        ...sets,
        phrases: [...last.sets.phrases, ...sets.phrases],
      };
  });
  const same = new Map<string, Line[]>();
  const keyOf = ({ sets, like }: Line) =>
    like ? like.key : sets ? `${sets.name} ${sets.phrases.join()}` : undefined;
  for (const line of lines) {
    const key = keyOf(line);
    if (key !== undefined) same.set(key, [...(same.get(key) ?? []), line]);
  }
  const groups = lines.flatMap((line): StepGroup[] => {
    const alike = same.get(keyOf(line) ?? "") ?? [line];
    if (alike[0] !== line) return [];
    const [n, all] = [alike.length, alike.flatMap((l) => l.steps)];
    const { sets, like, names } = line;
    const text = names
      ? names.tell(some(line.steps.map((i) => steps[i].names!.name)))
      : sets
        ? `${sentence(sets.phrases)} on ${n > 1 ? several(n, sets.name) : sets.called}`
        : like && n > 1
          ? like.tell(
              n,
              alike.every((l) => l.like!.id === like.id),
            )
          : line.text;
    return [{ text, steps: all }];
  });
  return { steps: steps.map((s) => s.text), groups };
}
