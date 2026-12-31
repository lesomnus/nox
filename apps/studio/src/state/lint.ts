import {
  infoOf,
  lintScreen,
  type Layer,
  type NodeCommand,
  type ScreenNode,
} from "../../../../tooling/catalog";
import type { AnyCommand } from "../client";
import { catalogName, isForeign } from "./nesting";
import { childrenOf, subtreeEnd } from "./tree";
import {
  addState,
  idleHandlers,
  needsState,
  separate,
  sharesWith,
  titleOf,
  wiredTo,
} from "./wiring";

/** An edit that solves an issue. `lines` is code to look at before. */
export type Fix = {
  label: string;
  summary: string;
  commands: AnyCommand[];
  lines?: string[];
};
export type Issue = {
  layer?: string;
  line: number;
  message: string;
  fix?: Fix;
  /** The page has it if any component draws one, which the code of the screen does not tell. */
  about?: "heading";
  /** Leads there in another way than by the layer. */
  show?: () => void;
};

/** Issues that say the same about different places. */
export type IssueGroup = { message: string; issues: Issue[] };
export function groupIssues(issues: readonly Issue[]): IssueGroup[] {
  const groups = new Map<string, Issue[]>();
  for (const issue of issues) {
    const same = groups.get(issue.message);
    if (same) same.push(issue);
    else groups.set(issue.message, [issue]);
  }
  return [...groups].map(([message, issues]) => ({ message, issues }));
}

type Attribute = { name: string; start: number; end: number; text?: string };
/** Split an opening tag into attributes without looking inside their values. */
export function attributesOf(opening: string): Attribute[] {
  const found: Attribute[] = [];
  let i = /^<\s*[\w.$]+/.exec(opening)?.[0].length ?? 0;
  while (i < opening.length) {
    const name = /^[A-Za-z_$][\w$:-]*/.exec(opening.slice(i))?.[0];
    if (!name) {
      i = opening[i] === "{" ? closing(opening, i) : i + 1;
      continue;
    }
    const start = i;
    i += name.length;
    const equals = /^\s*=\s*/.exec(opening.slice(i))?.[0];
    if (!equals) {
      found.push({ name, start, end: i });
      continue;
    }
    i += equals.length;
    const from = i;
    i =
      opening[i] === "{"
        ? closing(opening, i)
        : opening.indexOf(opening[i], i + 1) + 1 || opening.length;
    found.push({ name, start, end: i, text: opening.slice(from, i) });
  }
  return found;
}
/** The end of a brace group, skipping braces in strings. */
export function closing(text: string, start: number) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === "{") depth++;
    else if (c === "}" && !--depth) return i + 1;
    else if (c === '"' || c === "'" || c === "`") {
      for (i++; i < text.length && text[i] !== c; i++)
        if (text[i] === "\\") i++;
    }
  }
  return text.length;
}

/** The screen as the catalog rules see it, keeping the layer of every node. */
function screenTree(source: string, layers: readonly Layer[]) {
  const owner = new Map<ScreenNode, Layer>();
  function build(layer: Layer): ScreenNode {
    const props: Record<string, unknown> = {};
    const attributes = attributesOf(layer.opening);
    for (const { name, text } of attributes) {
      const field = layer.fields.find((f) => f.name === name);
      props[name] = field?.value ?? text ?? true;
    }
    const inner = layer.start + layer.opening.length;
    const all = childrenOf(layers, layer.id).flatMap((l) =>
      l.fragment ? childrenOf(layers, l.id) : [l],
    );
    const children = all.filter((l) => l.start >= inner).map(build);
    const slots: Record<string, ScreenNode[]> = {};
    for (const child of all.filter((l) => l.start < inner)) {
      const at = child.start - layer.start;
      const slot = attributes.find((a) => a.start <= at && at < a.end);
      if (slot) (slots[slot.name] ??= []).push(build(child));
    }
    // Text, expressions and other elements between the child layers.
    let rest = "";
    let from = inner;
    for (const child of all.filter((l) => l.start >= inner)) {
      rest += source.slice(from, child.start);
      from = Math.max(from, child.end);
    }
    rest += source.slice(from, layer.end).replace(/<\/[^<]*$/, "");
    rest = rest.replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "").trim();
    if (rest) {
      const accepts = infoOf(catalogName(layer))?.slots.children?.accepts;
      if (accepts === "any" || accepts?.includes("text") || !/[{<]/.test(rest))
        children.push({ name: "text" });
      // An expression cannot be checked, but it does count as content.
      else props.children = rest;
    }
    const name = catalogName(layer);
    const node: ScreenNode = { name, props, children, slots };
    owner.set(node, layer);
    return node;
  }
  const roots = layers.filter((l) => l.depth === 0).map(build);
  return { roots, owner };
}

function find(root: ScreenNode, path: readonly (string | number)[]) {
  let node: ScreenNode | undefined = root;
  let slot: string | undefined;
  for (const step of path) {
    if (typeof step === "string") {
      slot = step;
      continue;
    }
    node = slot ? node?.slots?.[slot]?.[step] : node?.children?.[step];
    slot = undefined;
  }
  return node;
}

function removeImport(names: string, local: string): Fix {
  const [, name = local] =
    new RegExp(
      `([\\w$]+)\\s+as\\s+${local.replace(/\$/g, "\\$")}(?![\\w$])`,
    ).exec(names) ?? [];
  return {
    label: "Remove unused import",
    summary: `Remove the import of ${local}`,
    commands: [
      {
        type: "remove_import",
        module: "@lesomnus/nox",
        name,
        ...(name !== local && { alias: local }),
      },
    ],
  };
}

/** Handlers that a preset or somebody left empty, so that a control does nothing. */
function deadControls(source: string, layers: readonly Layer[]): Issue[] {
  return layers.flatMap((layer): Issue[] => {
    const [handler] = idleHandlers(layer);
    if (!handler) return [];
    const { id, line, name } = layer;
    const issue = {
      layer: id,
      line,
      message: `${handler} of ${name} does nothing.`,
    };
    if (!needsState(layer)) return [issue];
    const { summary, lines, commands } = addState(layer, source, layers);
    return [
      { ...issue, fix: { label: "Add state", summary, lines, commands } },
    ];
  });
}

/** Controls that change together, mostly because one is a copy of the other. */
function sharedStates(
  source: string,
  layers: readonly Layer[],
  intended: readonly string[],
): Issue[] {
  return layers.flatMap((layer): Issue[] => {
    const state = wiredTo(layer, source);
    if (!state || intended.includes(state.name)) return [];
    const [first] = sharesWith(layer, layers, source);
    // A dialog that a switch opens has the same state on purpose.
    if (!first || first.name !== layer.name) return [];
    if (layers.indexOf(first) > layers.indexOf(layer)) return [];
    const { summary, commands } = separate(layer, source);
    return [
      {
        layer: layer.id,
        line: layer.line,
        message: `${titleOf(layer, layers)} and ${titleOf(first, layers)} change together, because both have the state “${state.name}”.`,
        fix: { label: "Give it its own", summary, commands },
      },
    ];
  });
}

const inputs = ["input", "textarea", "select"];
/** Inputs that a screen reader calls something else than the label next to them. */
function misnamedInputs(layers: readonly Layer[]): Issue[] {
  return layers.flatMap((layer): Issue[] => {
    const label = valueOf(layer, "label");
    if (layer.name !== "FormField" || typeof label !== "string") return [];
    const inside = layers.slice(
      layers.indexOf(layer) + 1,
      subtreeEnd(layers, layers.indexOf(layer)),
    );
    const found = inside.filter((l) => l.html && inputs.includes(l.name));
    if (found.length !== 1) return [];
    const [{ id, line }] = found;
    const name = valueOf(found[0], "aria-label");
    if (typeof name !== "string" || name === label) return [];
    return [
      {
        layer: id,
        line,
        message: `The field “${label}” is announced as “${name}”.`,
        fix: {
          label: "Use the label",
          summary: `Name the input after “${label}”`,
          commands: [{ type: "remove_attribute", id, name: "aria-label" }],
        },
      },
    ];
  });
}

const valueOf = (layer: Layer, name: string) =>
  layer.fields.find((f) => f.name === name)?.value;
const pages = ["AppShell", "ListPage", "DetailPage", "PageToolbar"];
/**
 * Pages without a first heading. Only a screen that looks like a page counts, with a title or a
 * layout for pages. A card can leave the heading to the page around it.
 */
function missingHeading(source: string, layers: readonly Layer[]): Issue[] {
  if (/<h1\b|\bas=\{?\s*["']h1["']/.test(source)) return [];
  const heads = (l: Layer) =>
    l.name === "PageHeader" &&
    [undefined, "h1"].includes(valueOf(l, "titleAs") as string);
  if (layers.some(heads)) return [];
  const title = layers.find(
    (l) => l.name === "Text" && valueOf(l, "variant") === "title",
  );
  const page = layers.find((l) => pages.includes(l.name));
  if (!title)
    return page
      ? [
          {
            layer: page.id,
            line: page.line,
            about: "heading",
            message:
              "This page has no main heading (h1). Add a Title, or set the Element of a Text.",
          },
        ]
      : [];
  const as = title.fields.find((f) => f.name === "as");
  const { id, line } = title;
  const issue = {
    layer: id,
    line,
    about: "heading" as const,
    message: "This page has no main heading (h1). Its title could be one.",
  };
  if (!as || as.locked) return [issue];
  return [
    {
      ...issue,
      fix: {
        label: "Make it the h1",
        summary: "Make the title the main heading",
        commands: [{ type: "set", id, name: "as", value: "h1" }],
      },
    },
  ];
}

/** Imports of Nox components that nothing in the file mentions. */
function unusedImports(source: string): Issue[] {
  const imports = /import\s*\{([^}]*)\}\s*from\s*["']@lesomnus\/nox["']/g;
  return [...source.matchAll(imports)].flatMap((match) => {
    const elsewhere =
      source.slice(0, match.index) +
      source.slice(match.index + match[0].length);
    const names = match[1]
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "")
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part && !part.startsWith("type "))
      .map((part) => part.split(/\s+as\s+/).at(-1)!);
    return names
      .filter(
        (name) => !new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(elsewhere),
      )
      .map((name) => ({
        line: source
          .slice(0, match.index + match[0].search(new RegExp(`\\b${name}\\b`)))
          .split("\n").length,
        message: `${name} is imported but not used.`,
        fix: removeImport(match[1], name),
      }));
  });
}

/** Everything worth fixing before the screen goes to the application. */
export function lintSource(
  source: string,
  layers: readonly Layer[],
  /** The states that several controls have on purpose. */
  shared: readonly string[] = [],
): Issue[] {
  // The text and the layers arrive separately and can differ briefly.
  if (layers.some((l) => !source.startsWith(l.opening, l.start))) return [];
  const { roots, owner } = screenTree(source, layers);
  const problems = roots.flatMap((root) =>
    lintScreen(root).flatMap(({ path, message }): Issue[] => {
      const node = find(root, path);
      const layer = node && owner.get(node);
      // Nobody knows where a component of the app may be.
      return layer && !isForeign(layer)
        ? [{ layer: layer.id, line: layer.line, message }]
        : [];
    }),
  );
  return [
    ...problems,
    ...deadControls(source, layers),
    ...sharedStates(source, layers, shared),
    ...misnamedInputs(layers),
    ...missingHeading(source, layers),
    ...unusedImports(source),
  ];
}
