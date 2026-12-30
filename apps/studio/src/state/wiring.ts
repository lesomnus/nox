import type { Layer, NodeCommand, Property } from "../../../../tooling/catalog";
import type { AnyCommand, OutlineSymbol } from "../client";
import { quoteFor } from "../source/quotes";
import { attributesOf } from "./lint";
import { scopeOf } from "./shared";
import { parentOf, pathTo } from "./tree";

/** Which properties of a component show and change its state. */
type Connection = {
  value: string;
  event: string;
  /** What the event sets it to. Otherwise the event brings the value. */
  sets?: string;
  /** Where the event has the value, if it is not the value itself. */
  reads?: string;
  /** What the state is called if the layer has no name that would do. */
  name: string;
  /** Its label asks for something and names nothing, so the state never gets its name from it. */
  prompts?: true;
};
const overlay = { value: "open", event: "onClose", sets: "false" } as const;
const connections: Readonly<Record<string, Connection>> = {
  Switch: { value: "checked", event: "onChange", name: "enabled" },
  SegmentedControl: { value: "value", event: "onChange", name: "view" },
  ValueMenu: { value: "value", event: "choose", name: "option" },
  Tabs: { value: "value", event: "onValueChange", name: "tab" },
  Dialog: { ...overlay, name: "dialogOpen" },
  Drawer: { ...overlay, name: "drawerOpen" },
  CommentThread: {
    value: "expanded",
    event: "onExpandedChange",
    name: "repliesOpen",
  },
  CommentComposer: {
    value: "value",
    event: "onChange",
    reads: "currentTarget.value",
    name: "draft",
    prompts: true,
  },
};
export const connectionOf = (layer: Layer): Connection | undefined =>
  Object.hasOwn(connections, layer.name) && !layer.local && !layer.external
    ? connections[layer.name]
    : undefined;

/** The code of an attribute without the braces around it, or undefined if it is missing. */
function codeOf(layer: Layer, name: string) {
  const attribute = attributesOf(layer.opening).find((a) => a.name === name);
  if (!attribute) return undefined;
  return (attribute.text ?? "true").replace(/^\{\s*([\s\S]*?)\s*\}$/, "$1");
}
/** Whether a handler has nothing in it. The edit server decides by the same rule. */
export const isIdle = (code: string | undefined) =>
  code === undefined ||
  code === "undefined" ||
  /^\(?[\w$,\s]*\)?\s*=>\s*(\{\s*\}|undefined|null|void 0)$/.test(code);
const isFixed = (code: string | undefined) =>
  code === undefined ||
  /^(true|false|null|undefined|-?[\d.]+|"[^"]*"|'[^']*')$/.test(code);

/** The handlers of a layer that are there and do nothing. */
export const idleHandlers = (layer: Layer) =>
  attributesOf(layer.opening)
    .map(({ name }) => name)
    .filter(
      (name) =>
        (/^on[A-Z]/.test(name) || name === connectionOf(layer)?.event) &&
        isIdle(codeOf(layer, name)),
    );

/** Whether a control always shows the same, because nothing in the screen changes it. */
export function needsState(layer: Layer) {
  const connection = connectionOf(layer);
  return (
    !!connection &&
    isFixed(codeOf(layer, connection.value)) &&
    isIdle(codeOf(layer, connection.event))
  );
}

/** An edit that writes code, and the lines of it that somebody should see before. */
export type Wiring = {
  summary: string;
  lines: string[];
  commands: AnyCommand[];
};

const reserved = new Set(
  "break case catch class const continue default delete do else enum export extends false finally for function if import in instanceof let new null return static super switch this throw true try typeof var void while with yield await async".split(
    " ",
  ),
);
const setterOf = (name: string) =>
  `set${name[0].toUpperCase()}${name.slice(1)}`;
/** A name after what the designer calls it. */
function nameFor(label: string, fallback: string) {
  const words = label.match(/[A-Za-z][A-Za-z0-9]*/g) ?? [];
  const plain = /^[\x20-\x7e]*$/.test(label) ? words.slice(0, 3) : [];
  const joined = plain
    .map((w, i) => (i ? w[0].toUpperCase() : w[0].toLowerCase()) + w.slice(1))
    .join("");
  return !joined || reserved.has(joined) ? fallback : joined;
}
/** The same, which means nothing else in the file yet. */
export function freeName(label: string, fallback: string, source: string) {
  const base = nameFor(label, fallback);
  // `open` in `open={…}` or `a.open` is not a variable.
  const used = (name: string) =>
    new RegExp(`(?<![\\w$.])${name}(?![\\w$]|=[^=>])`).test(source);
  for (let i = 1; ; i++) {
    const name = i > 1 ? `${base}${i}` : base;
    if (!used(name) && !used(setterOf(name))) return name;
  }
}

const labelOf = (layer: Layer) =>
  connectionOf(layer)?.prompts
    ? ""
    : String(layer.fields.find((f) => f.name === "label")?.value ?? "");
/** What the event of a control does to its state. */
const handlerOf = ({ sets, reads }: Connection, setter: string) =>
  sets
    ? `() => ${setter}(${sets})`
    : reads
      ? `(event) => ${setter}(event.${reads})`
      : setter;
/** The same for a command. */
const eventOf = ({ value, event, sets, reads }: Connection) => ({
  value,
  event,
  ...(sets && { sets }),
  ...(reads && { reads }),
});
/** What a button says that leaves a dialog. */
const closing = /^\s*(close|cancel|done|dismiss|got it|ok|okay)\s*$/i;
/** Gives a control a state of its own. */
export function addState(
  layer: Layer,
  source: string,
  /** To connect the buttons in it that are there to close it as well. */
  layers: readonly Layer[] = [],
  /** The one that is about to get a connection anyway. */
  except?: string,
) {
  const connection = connectionOf(layer)!;
  const { value, event, sets } = connection;
  const name = freeName(labelOf(layer), connection.name, source);
  const init = codeOf(layer, value) ?? (sets ? "false" : '""');
  const setter = setterOf(name);
  const handler = handlerOf(connection, setter);
  const closers = sets
    ? layers.filter(
        (l) =>
          l.name === "Button" &&
          l.id !== except &&
          isIdle(codeOf(l, "onClick")) &&
          closing.test(
            String(l.fields.find((f) => f.name === "content")?.value ?? ""),
          ) &&
          // Not one of another dialog inside.
          pathTo(layers, l.id)
            .filter((p) => connectionOf(p)?.sets)
            .at(-1) === layer,
      )
    : [];
  return {
    name,
    summary: `Add state “${name}” to ${layer.name}`,
    lines: [
      `const [${name}, ${setter}] = useState(${init});`,
      `<${layer.name} ${value}={${name}} ${event}={${handler}}>`,
      ...closers.map(() => `<Button onClick={${handler}}>`),
    ],
    commands: [
      {
        type: "connect_state",
        id: layer.id,
        name,
        init,
        ...eventOf(connection),
      },
      ...closers.map(({ id }) => ({
        type: "connect_event" as const,
        id,
        event: "onClick" as const,
        state: name,
        to: "off" as const,
      })),
    ],
  } satisfies Wiring & { name: string };
}

/** The state that a control shows and changes, connected the way that Studio does it. */
export type Wired = { name: string; init: string };
export function wiredTo(layer: Layer, source: string): Wired | undefined {
  const connection = connectionOf(layer);
  if (!connection) return;
  const name = codeOf(layer, connection.value) ?? "";
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) return;
  const setter = setterOf(name);
  const handler = handlerOf(connection, setter);
  if (codeOf(layer, connection.event)?.replace(/\s+/g, " ") !== handler) return;
  const escaped = (text: string) => text.replaceAll("$", "\\$");
  const init = new RegExp(
    `const \\[\\s*${escaped(name)},\\s*${escaped(setter)},?\\s*\\]\\s*=\\s*[\\w$.]*useState\\(\\s*("[^"]*"|'[^']*'|[^\\s()]*?),?\\s*\\)`,
  ).exec(source)?.[1];
  // Another state cannot begin the same way if that takes more code.
  return init && isFixed(init) ? { name, init } : undefined;
}
/** The command that connects a control with a state, which is new if it has an `init`. */
function connect(layer: Layer, name: string, init?: string): AnyCommand {
  return {
    type: "connect_state",
    id: layer.id,
    name,
    ...(init !== undefined && { init }),
    ...eventOf(connectionOf(layer)!),
  };
}

const call =
  /^\(\) =>\s+([\w$]+)\(\s*(true|false|(?:\(\s*value,?\s*\)|value) =>\s+!value),?\s*\)$/;
/**
 * Gives layers and what is inside them states of their own, instead of those that they share with
 * the layers they were copied from. A button among them then turns on the copy.
 */
export function ownStates(
  layers: readonly Layer[],
  ids: readonly string[],
  source: string,
): { names: string[]; commands: AnyCommand[] } {
  const chosen = layers.filter((l) =>
    pathTo(layers, l.id).some((p) => ids.includes(p.id)),
  );
  // One element of a list stands for all of its rows, which cannot have a state each.
  const alone = chosen.filter(
    (l) => !pathTo(layers, l.id).some((p) => scopeOf(p) === "template"),
  );
  const names = new Map<string, string>();
  const commands = alone.flatMap((layer) => {
    const state = wiredTo(layer, source);
    if (!state) return [];
    const known = names.get(state.name);
    if (known) return [connect(layer, known)];
    const { name: fallback } = connectionOf(layer)!;
    const used = [source, ...names.values()].join("\n");
    const name = freeName(labelOf(layer), fallback, used);
    names.set(state.name, name);
    return [connect(layer, name, state.init)];
  });
  const buttons = alone.flatMap((layer) =>
    clicksOf(layer).flatMap((event): AnyCommand[] => {
      const [, setter, how] = call.exec(codeOf(layer, event) ?? "") ?? [];
      const own = [...names].find(([name]) => setterOf(name) === setter)?.[1];
      if (!own) return [];
      const to = how === "true" ? "on" : how === "false" ? "off" : "toggle";
      return [{ type: "connect_event", id: layer.id, event, state: own, to }];
    }),
  );
  return { names: [...names.values()], commands: [...commands, ...buttons] };
}

/** The other controls that show and change the state of one. */
export const sharesWith = (
  layer: Layer,
  layers: readonly Layer[],
  source: string,
) => {
  const own = wiredTo(layer, source)?.name;
  const root = (id: string) => pathTo(layers, id)[0]?.id;
  return own === undefined
    ? []
    : layers.filter(
        (l) =>
          l !== layer &&
          wiredTo(l, source)?.name === own &&
          root(l.id) === root(layer.id),
      );
};
/** Separates a control from those it shares a state with. */
export function separate(layer: Layer, source: string): Wiring {
  const { names, commands } = ownStates(
    [{ ...layer, depth: 0 }],
    [layer.id],
    source,
  );
  return {
    summary: `Give ${layer.name} its own state “${names[0]}”`,
    lines: [],
    commands,
  };
}
/** The states of other controls that one could show instead of its own. */
export function statesFor(
  layer: Layer,
  layers: readonly Layer[],
  source: string,
) {
  const own = wiredTo(layer, source);
  const kind = (init = "") => /^["']/.test(init);
  const root = (id: string) => pathTo(layers, id)[0]?.id;
  const found = new Map<string, Layer[]>();
  for (const other of layers) {
    if (other === layer || root(other.id) !== root(layer.id)) continue;
    const state = wiredTo(other, source);
    if (!state || kind(state.init) !== kind(own?.init)) continue;
    found.set(state.name, [...(found.get(state.name) ?? []), other]);
  }
  return [...found].map(([name, users]) => ({
    name,
    users: users.map((l) => titleOf(l, layers)).join(", "),
    wiring: {
      summary: `Share the state “${name}” with ${layer.name}`,
      lines: [],
      commands: [connect(layer, name)],
    } satisfies Wiring,
  }));
}

const textIn = (layer: Layer, name: string) => {
  const field = layer.fields.find((f) => f.name === name);
  return field && !field.locked && typeof field.value === "string"
    ? field.value
    : "";
};
/**
 * Two texts that say the same for the eye and for the ear, because neither Switch nor Section shows
 * its label: the text beside a Switch, and the heading in a Section.
 */
const twins: readonly {
  spoken: readonly [component: string, name: string];
  shown: readonly [component: string, name: string];
  /** Whether the text is where it means the other one. */
  belongs: (layers: readonly Layer[], spoken: Layer, shown: Layer) => boolean;
}[] = [
  {
    spoken: ["Switch", "label"],
    shown: ["Text", "content"],
    belongs: (layers, spoken, shown) => {
      const parent = parentOf(layers, shown.id);
      return !!parent && parent === parentOf(layers, spoken.id);
    },
  },
  ...["Section", "TableSection"].map((name) => ({
    spoken: [name, "aria-label"] as const,
    shown: ["SectionHeading", "title"] as const,
    belongs: (layers: readonly Layer[], spoken: Layer, shown: Layer) =>
      parentOf(layers, shown.id) === spoken,
  })),
];
/** Both go on saying the same when one of them changes. */
export function twinsOf(
  commands: readonly NodeCommand[],
  layers: readonly Layer[],
): NodeCommand[] {
  return commands.flatMap((c): NodeCommand[] => {
    if (c.type !== "set" || c.path?.length || typeof c.value !== "string")
      return [];
    const layer = layers.find((l) => l.id === c.id);
    const before = layer && textIn(layer, c.name);
    if (!before || !c.value.trim()) return [];
    return twins.flatMap(({ spoken, shown, belongs }) => {
      const names = ([component, name]: readonly [string, string]) =>
        layer.name === component && c.name === name;
      const from = names(spoken) ? spoken : shown;
      if (!names(from)) return [];
      const to = from === spoken ? shown : spoken;
      return layers
        .filter(
          (other) =>
            other.name === to[0] &&
            textIn(other, to[1]) === before &&
            (from === spoken
              ? belongs(layers, layer, other)
              : belongs(layers, other, layer)) &&
            !commands.some(
              (o) => o.type === "set" && o.id === other.id && o.name === to[1],
            ),
        )
        .map(({ id }) => ({ type: "set", id, name: to[1], value: c.value }));
    });
  });
}

/**
 * Commands that rename the states of controls whose label changes, as long as the state is named
 * after the label it had and nobody else shows it.
 */
export function renamesFor(
  commands: readonly AnyCommand[],
  layers: readonly Layer[],
  source: string,
): AnyCommand[] {
  return commands.flatMap((c): AnyCommand[] => {
    if (c.type !== "set" || c.name !== "label" || "path" in c) return [];
    const layer = layers.find((l) => l.id === c.id);
    const state = layer && wiredTo(layer, source);
    if (!state || sharesWith(layer, layers, source).length) return [];
    const { name: fallback, value, prompts } = connectionOf(layer)!;
    if (prompts) return [];
    const base = nameFor(labelOf(layer), fallback);
    const next = nameFor(String(c.value), fallback);
    const rest = state.name.startsWith(base)
      ? state.name.slice(base.length)
      : undefined;
    if (rest === undefined || !/^\d*$/.test(rest) || next === base) return [];
    const name = freeName(String(c.value), fallback, source);
    return [{ type: "rename_state", id: layer.id, value, name }];
  });
}

/** A state of the component that is `true` or `false`. */
export type Flag = { name: string; setter: string };
/** The flags of the component around a layer, from the outline of the same source. */
export function flagsAround(
  symbols: readonly OutlineSymbol[],
  source: string,
  layer: Layer,
): Flag[] {
  // The outline counts bytes.
  const bytes = new TextEncoder().encode(source);
  const at = new TextEncoder().encode(source.slice(0, layer.start)).length;
  const text = ({ range }: OutlineSymbol) =>
    new TextDecoder().decode(bytes.slice(range.start, range.end));
  const owner = symbols.find(
    ({ range, kind }) =>
      kind === "component" && range.start <= at && at < range.end,
  );
  return (owner?.children ?? []).flatMap((part) => {
    const [name, setter, ...rest] = part.bindings ?? [];
    const flag = /useState(<boolean>)?\(\s*(true|false)?\s*\)/.exec(text(part));
    return part.kind === "state" && setter && !rest.length && flag
      ? flag[1] || flag[2]
        ? [{ name, setter }]
        : []
      : [];
  });
}

/** The clicks that Studio can say something about, by the property for each. */
export function clicksOf(layer: Layer): string[] {
  if (layer.html)
    return ["button", "a"].includes(layer.name) ? ["onClick"] : [];
  if (layer.name === "Button" && !layer.local && !layer.external)
    return ["onClick"];
  if (layer.project === undefined) return [];
  return layer.fields.flatMap((field) =>
    field.kind === "function" &&
    !field.returns &&
    /^on([A-Z]\w*)?(Click|Press|Tap)$/.test(field.name)
      ? [field.name]
      : [],
  );
}
/** `on click` for `onClick`, and `on retry press` for `onRetryPress`. */
export const clickName = (event: string) =>
  event.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
/** Whether the element goes to an address anyway. */
export const isLink = (layer: Layer) => !!layer.html && layer.name === "a";

/** What routers call the address of their `Link`. */
export const routers: Readonly<Record<string, string>> = {
  "react-router": "to",
  "react-router-dom": "to",
  "@remix-run/react": "to",
  "@tanstack/react-router": "to",
  "next/link": "href",
  wouter: "href",
};
/**
 * Whether a property is where a click goes. Any `href` is, and so is the `to` of a router. For a
 * component of the app, `to` can mean anything, such as a person, unless an address is in it.
 */
export function isAddress(layer: Layer, { name, kind, value }: Property) {
  if (kind !== "text") return false;
  // What a style sheet or a drawing has is no place to go to.
  if (name === "href") return !layer.html || ["a", "area"].includes(layer.name);
  if (name !== "to" || layer.html) return false;
  const { module = "" } = layer;
  return (
    (Object.hasOwn(routers, module) && routers[module] === "to") ||
    (typeof value === "string" && value.startsWith("/"))
  );
}

/** What a click on a button does. */
export type Interaction =
  | { kind: "none" }
  | { kind: "open"; layer: Layer }
  | { kind: "toggle" | "on" | "off"; state: string }
  | { kind: "navigate"; href: string }
  /** Code that Studio did not write. */
  | { kind: "custom"; code: string };

const overlays = (layers: readonly Layer[], button: Layer) => {
  const root = (id: string) => pathTo(layers, id)[0]?.id;
  return layers.filter(
    (l) =>
      (l.name === "Dialog" || l.name === "Drawer") &&
      root(l.id) === root(button.id),
  );
};
export function interactionOf(
  button: Layer,
  layers: readonly Layer[],
  flags: readonly Flag[],
  event = "onClick",
): Interaction {
  const code = codeOf(button, event);
  if (isIdle(code)) return { kind: "none" };
  // A long call has breaks and maybe a comma.
  const href =
    /^\(\) =>\s+window\.location\.assign\(\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'),?\s*\)$/.exec(
      code!,
    );
  if (href)
    return {
      kind: "navigate",
      href: href[1].slice(1, -1).replace(/\\(.)/g, "$1"),
    };
  const turn = call.exec(code!);
  const flag = turn && flags.find((f) => f.setter === turn[1]);
  if (!flag) return { kind: "custom", code: code! };
  if (turn[2] === "true") {
    const layer = overlays(layers, button).find(
      (l) => codeOf(l, "open") === flag.name,
    );
    return layer ? { kind: "open", layer } : { kind: "on", state: flag.name };
  }
  const kind = turn[2] === "false" ? "off" : "toggle";
  return { kind, state: flag.name };
}

type Target = {
  value: string;
  label: string;
  /** Why it cannot be chosen. */
  problem?: string;
  wiring?: Wiring;
};
/** What a dialog or a control is called in a list of them. */
export function titleOf(layer: Layer, layers: readonly Layer[]) {
  const inside = layers.filter((l) => pathTo(layers, l.id).includes(layer));
  const title =
    inside.find((l) => l.name === "DialogTitle") ??
    inside.find((l) => l.name === "Text");
  const field = (l: Layer | undefined, name: string) =>
    l?.fields.find((f) => f.name === name)?.value;
  const text = field(layer, "label") ?? field(title, "content");
  return text ? `${layer.name} “${String(text)}”` : layer.name;
}
/** Everything a button can do on this screen, with the edit for each. */
export function targetsOf(
  button: Layer,
  layers: readonly Layer[],
  flags: readonly Flag[],
  source: string,
  event = "onClick",
): Target[] {
  const { id, name: tag } = button;
  const on = clickName(event);
  const click = (
    flag: Flag,
    to: "on" | "off" | "toggle",
    before?: ReturnType<typeof addState>,
  ) => {
    const how = { on: "true", off: "false", toggle: "(value) => !value" }[to];
    return {
      lines: [
        ...(before?.lines ?? []),
        `<${tag} ${event}={() => ${flag.setter}(${how})}>`,
      ],
      commands: [
        ...(before?.commands ?? []),
        { type: "connect_event", id, event, state: flag.name, to },
      ] satisfies AnyCommand[],
    };
  };
  const connected = (layer: Layer, to: "on" | "toggle") => {
    if (needsState(layer)) {
      const before = addState(layer, source, layers, id);
      const { name } = before;
      return click({ name, setter: setterOf(name) }, to, before);
    }
    const variable = codeOf(layer, connectionOf(layer)!.value);
    const flag = flags.find((f) => f.name === variable);
    return flag && click(flag, to);
  };
  const opens = overlays(layers, button).map((layer): Target => {
    const label = titleOf(layer, layers);
    // A button inside a dialog that opens the same dialog makes no sense.
    const own = pathTo(layers, id).includes(layer);
    const wiring = own ? undefined : connected(layer, "on");
    return {
      value: `open:${layer.id}`,
      label: `Open ${label}`,
      ...(wiring
        ? { wiring: { summary: `Open ${label} ${on}`, ...wiring } }
        : {
            problem: own
              ? "This is inside of it."
              : "Code decides when this opens.",
          }),
    };
  });
  const closes = pathTo(layers, id)
    .filter((l) => l.name === "Dialog" || l.name === "Drawer")
    .flatMap((layer): Target[] => {
      const label = titleOf(layer, layers);
      const variable = codeOf(layer, "open");
      const flag = flags.find((f) => f.name === variable);
      const before = needsState(layer)
        ? addState(layer, source, layers, id)
        : undefined;
      const target = before
        ? { name: before.name, setter: setterOf(before.name) }
        : flag;
      return target
        ? [
            {
              value: `off:${target.name}`,
              label: `Close ${label}`,
              wiring: {
                summary: `Close ${label} ${on}`,
                ...click(target, "off", before),
              },
            },
          ]
        : [];
    });
  const switches = layers
    .filter((l) => l.name === "Switch" && needsState(l))
    .flatMap((layer): Target[] => {
      const label = titleOf(layer, layers);
      const wiring = connected(layer, "toggle");
      return wiring
        ? [
            {
              value: `switch:${layer.id}`,
              label: `Toggle ${label}`,
              wiring: { summary: `Toggle ${label} ${on}`, ...wiring },
            },
          ]
        : [];
    });
  const toggles = flags.map(
    (flag): Target => ({
      value: `toggle:${flag.name}`,
      label: `Toggle ${flag.name}`,
      wiring: {
        summary: `Toggle ${flag.name} ${on}`,
        ...click(flag, "toggle"),
      },
    }),
  );
  return [...opens, ...closes, ...switches, ...toggles];
}

export const disconnect = ({ id, name }: Layer, event = "onClick"): Wiring => ({
  summary: `Do nothing ${clickName(event)}`,
  lines: [`<${name}>`],
  commands: [{ type: "connect_event", id, event }],
});
/** Why an address cannot be used. The edit server refuses the same ones. */
export function hrefProblem(href: string) {
  if (!href.trim()) return "Type a path such as /orders, or a web address.";
  if (/[\x00-\x20\x7f]/.test(href)) return "An address has no spaces.";
  if (/^[^/?#]*:/.test(href) && !/^(https?|mailto|tel):/i.test(href))
    return "Use a path, or an address that starts with https:, mailto: or tel:.";
}
const quoted = (text: string) => {
  const quote = quoteFor(text, '"');
  const escaped = text.replace(/["'\\]/g, (c) =>
    c === "\\" || c === quote ? `\\${c}` : c,
  );
  return quote + escaped + quote;
};
export const navigate = (
  { id, name }: Layer,
  href: string,
  event = "onClick",
): Wiring => ({
  summary: `Go to ${href} ${clickName(event)}`,
  lines: [`<${name} ${event}={() => window.location.assign(${quoted(href)})}>`],
  commands: [{ type: "connect_event", id, event, href }],
});
