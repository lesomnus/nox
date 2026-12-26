import type { Layer } from "../../../../tooling/catalog";
import type { AnyCommand, OutlineSymbol } from "../client";
import { quoteFor } from "../source/style";
import { attributesOf } from "./lint";
import { pathTo } from "./tree";

/** Which properties of a component show and change its state. */
type Connection = {
  value: string;
  event: string;
  /** What the event sets it to. Otherwise the event brings the value. */
  sets?: string;
  /** What the state is called if the layer has no name that would do. */
  name: string;
};
const overlay = { value: "open", event: "onClose", sets: "false" } as const;
const connections: Readonly<Record<string, Connection>> = {
  Switch: { value: "checked", event: "onChange", name: "enabled" },
  SegmentedControl: { value: "value", event: "onChange", name: "view" },
  ValueMenu: { value: "value", event: "choose", name: "option" },
  Tabs: { value: "value", event: "onValueChange", name: "tab" },
  Dialog: { ...overlay, name: "dialogOpen" },
  Drawer: { ...overlay, name: "drawerOpen" },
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
/** A name after what the designer calls it, which means nothing else in the file yet. */
export function freeName(label: string, fallback: string, source: string) {
  const words = label.match(/[A-Za-z][A-Za-z0-9]*/g) ?? [];
  const plain = /^[\x20-\x7e]*$/.test(label) ? words.slice(0, 3) : [];
  const joined = plain
    .map((w, i) => (i ? w[0].toUpperCase() : w[0].toLowerCase()) + w.slice(1))
    .join("");
  const base = !joined || reserved.has(joined) ? fallback : joined;
  // `open` in `open={…}` or `a.open` is not a variable.
  const used = (name: string) =>
    new RegExp(`(?<![\\w$.])${name}(?![\\w$]|=[^=>])`).test(source);
  for (let i = 1; ; i++) {
    const name = i > 1 ? `${base}${i}` : base;
    if (!used(name) && !used(setterOf(name))) return name;
  }
}

/** Gives a control a state of its own. */
export function addState(layer: Layer, source: string) {
  const connection = connectionOf(layer)!;
  const { value, event, sets } = connection;
  const label = layer.fields.find((f) => f.name === "label")?.value;
  const name = freeName(String(label ?? ""), connection.name, source);
  const init = codeOf(layer, value) ?? (sets ? "false" : '""');
  const setter = setterOf(name);
  const handler = sets ? `() => ${setter}(${sets})` : setter;
  return {
    name,
    summary: `Add state “${name}” to ${layer.name}`,
    lines: [
      `const [${name}, ${setter}] = useState(${init});`,
      `<${layer.name} ${value}={${name}} ${event}={${handler}}>`,
    ],
    commands: [
      {
        type: "connect_state",
        id: layer.id,
        name,
        init,
        value,
        event,
        ...(sets && { sets }),
      },
    ],
  } satisfies Wiring & { name: string };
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
  const call =
    /^\(\) =>\s+([\w$]+)\(\s*(true|false|(?:\(\s*value,?\s*\)|value) =>\s+!value),?\s*\)$/.exec(
      code!,
    );
  const flag = call && flags.find((f) => f.setter === call[1]);
  if (!flag) return { kind: "custom", code: code! };
  if (call[2] === "true") {
    const layer = overlays(layers, button).find(
      (l) => codeOf(l, "open") === flag.name,
    );
    return layer ? { kind: "open", layer } : { kind: "on", state: flag.name };
  }
  const kind = call[2] === "false" ? "off" : "toggle";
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
function titleOf(layer: Layer, layers: readonly Layer[]) {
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
      const before = addState(layer, source);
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
      const before = needsState(layer) ? addState(layer, source) : undefined;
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
