// What a model knows before it uses a tool: the components, and the screen it is asked about. The
// tools can tell all of it as well, one question at a time.
import { readFileSync } from "node:fs";
import type { Model, WireModel } from "../../../tooling/catalog";
import type { Permissions } from "../src/client/protocol";
import {
  componentNamed,
  screenOf,
  usesIn,
  viewOf,
} from "../src/state/component";

type Field = {
  name: string;
  options?: readonly (string | number)[];
  signature?: string;
};
type Component = {
  name: string;
  container?: boolean;
  fields: Field[];
  bindings?: Record<string, { type: string; required?: boolean }>;
  events?: Record<string, { signature: string; required?: boolean }>;
};
/** The parts of a catalog file that are told. */
export type CatalogFile = {
  module: string;
  tokens: Record<string, string[]>;
  /** What tokens for lengths are in pixels. */
  sizes?: Record<string, Record<string, number>>;
  components: Component[];
  presets?: {
    name: string;
    component?: string;
    template?: string;
    starter?: string;
  }[];
  project?: { components: (Component & { id: string })[] };
};

const own = new URL("../../../tooling/catalog/catalog.json", import.meta.url);
export const readCatalog = (path?: string): CatalogFile =>
  JSON.parse(readFileSync(path ?? own, "utf8"));

const SIZING =
  "width height minWidth maxWidth minHeight maxHeight grow shrink basis alignSelf justifySelf".split(
    " ",
  );
/** What the fields that bring their own input share. */
const FIELD = "label hint error required disabled dirty fullWidth name".split(
  " ",
);
const quoted = (value: string | number) =>
  /\s/.test(String(value)) ? `"${value}"` : value;

const PRESET = "nox.preset.";
type Preset = NonNullable<CatalogFile["presets"]>[number];
/** A `Section` is a grid that shares spare height among its rows. */
const BESIDE =
  '\nSections in columns get the same height, and a short one then spreads its rows. The sections of `section-columns` have `style={{ alignContent: "start" }}` against that. Start from the preset, and give every `Section` that you write next to a taller one the same.\n';
/** What a preset adds, with only the names of the elements that it begins with inside. */
function presetText({ name, component = "", template = "", starter }: Preset) {
  const code = template.replaceAll("{tag}", component);
  const inside = [...(starter ?? "").matchAll(/<([A-Z]\w*)/g)].map((m) => m[1]);
  const what = inside.length ? ` with ${[...new Set(inside)].join(", ")}` : "";
  return `- ${name.replace(PRESET, "")}: \`${code}\`${what}`;
}

/** Every component with its properties and what they take, in about three thousand tokens. */
export function catalogText(catalog: CatalogFile) {
  const { module, tokens, sizes = {}, components, project } = catalog;
  // The others are components under their own names.
  const presets = (catalog.presets ?? []).filter((p) => /\./.test(p.name));
  const box = components.find((c) => c.name === "Box")?.fields ?? [];
  const boxed = box.map((f) => f.name).filter((n) => !SIZING.includes(n));
  const line = (component: Component) => {
    const { name, container, fields, bindings = {}, events = {} } = component;
    const has = new Set(fields.map((f) => f.name));
    const groups = [
      { word: "FIELD", names: FIELD },
      { word: "SIZING", names: SIZING },
      { word: "SURFACE", names: boxed },
    ].filter(
      ({ names }) =>
        name !== "Box" && names.length > 0 && names.every((n) => has.has(n)),
    );
    const told = new Set(groups.flatMap((g) => g.names));
    const rest = fields
      .filter((f) => !told.has(f.name) && f.name !== "data-nox-name")
      .map(({ name, options, signature }) =>
        signature
          ? `${name}: \`${signature}\``
          : options?.length && options.length <= 8
            ? `${name}=${options.map(quoted).join("|").replace("h1|h2|h3|h4|h5|h6", "h1-h6")}`
            : name,
      );
    const all = [...rest, ...groups.map((g) => g.word)];
    const values = Object.entries(bindings).filter(
      ([name]) => !fields.some((f) => f.name === name),
    );
    const code = [
      ...values.map(([name, { type }]) => `${name}: \`${type}\``),
      ...Object.entries(events).map(
        ([name, { signature }]) => `${name}: \`${signature}\``,
      ),
    ];
    return `- ${name}${container ? " (container)" : ""}${all.length ? `: ${all.join(", ")}` : ""}${code.length ? `; in code ${code.join(", ")}` : ""}`;
  };
  return `## Components of \`${module}\`

Their properties; \`studio_catalog\` has their limits and details. SIZING stands for ${SIZING.join(", ")}. FIELD stands for ${FIELD.join(", ")}. SURFACE stands for every property of Box that is not in SIZING. What stands after "in code" are values and handlers, for \`set_attribute\` and \`insert_jsx\`. A handler gets exactly what its signature says: \`(value: string) => void\` takes the setter of a state as it is, \`(event: ChangeEvent) => void\` does not. Beyond these, components take the attributes and events of HTML.

${components.map(line).join("\n")}

Design tokens, for the properties that take them${catalog.sizes ? ", with their pixels unless the app has a theme of its own" : ""}: ${Object.entries(
    tokens,
  )
    .map(([kind, names]) => {
      const size = (name: string) => sizes[kind]?.[name];
      const all = names.map((name) =>
        size(name) === undefined ? name : `${name}=${size(name)}`,
      );
      return `${kind} (${all.join(", ")})`;
    })
    .join("; ")}.
${presets.length ? `\n\`insert\` also takes presets, with \`${PRESET}\` in front of the name. What each adds:\n\n${presets.map(presetText).join("\n")}\n${presets.some((p) => p.name === `${PRESET}section-columns`) ? BESIDE : ""}` : ""}${
    project?.components.length
      ? `\nThe app's own components, which \`insert\` takes by their ID:\n\n${project.components.map((c) => `${line(c)} — \`${c.id}\``).join("\n")}\n`
      : ""
  }`;
}

/** How a file is written, so that what is added looks like the rest of it. */
export function conventionsOf(source: string) {
  const imports = [
    ...source.matchAll(/^import\s+(?:([^"';]*?)\s+from\s+)?["']([^"']+)["']/gm),
  ].map(([, names = "", module]) => ({ names: names.trim(), module }));
  const sheets = imports.filter((i) => /\.module\.\w+$/.test(i.module));
  const found = sheets.map(({ names, module }) => {
    const used = new Set(
      [
        ...source.matchAll(
          new RegExp(`\\b${names.replace(/\W/g, "\\$&")}\\.([\\w$]+)`, "g"),
        ),
      ].map((m) => m[1]),
    );
    return `Styles come from the CSS Module ${module} as \`${names}\`${used.size ? `, with the classes ${[...used].join(", ")}` : ""}. Read it with \`studio_read\` if a request is about them. To change it, ask with \`studio_request_scope\` unless it is named above. Only rules with a single class can be edited, at every width or directly in one \`@media\`, and not \`:hover\`. The command \`rule\` adds one, also in a query.`;
  });
  const classes = [...source.matchAll(/className="([^"]*)"/g)]
    .flatMap((m) => m[1].split(/\s+/))
    .filter((c) => /^(-?[a-z]+:)*-?[a-z]+(-[\w./[\]%#]+)+$/.test(c));
  if (!sheets.length && classes.length > 2)
    found.push(
      `Elements are styled with utility classes such as ${[...new Set(classes)].slice(0, 5).join(", ")}. Go on in that way for HTML elements.`,
    );
  const from = imports.filter((i) => !sheets.includes(i)).map((i) => i.module);
  if (from.length)
    found.push(`It imports from ${[...new Set(from)].join(", ")}.`);
  return found;
}

/** Longer files are read with the tool, in the parts that matter. */
const SOURCE_LIMIT = 60_000;

/** The screen as the draft has it, with what may change. */
export function screenText(
  {
    path,
    revision,
    source,
    model,
  }: { path: string; revision: string; source: string; model: WireModel },
  allowed: Pick<Permissions, "operations" | "code" | "imports">,
  places: string[],
  /** The only component that may change. */
  component?: string,
  /** What style sheets give the layers under a condition only, as a page published it. */
  conditions: Record<string, Record<string, string[]>> = {},
) {
  const all = model as unknown as Model;
  const named = (name: string) => componentNamed(all, name);
  const { operations, code, imports } = allowed;
  const may = [
    ...(operations.length ? ["design commands"] : []),
    ...(code.includes("jsx") ? ["JSX as code"] : []),
    ...(code.includes("logic") ? ["state and handlers"] : []),
    ...(imports.length ? [`imports from ${imports.join(", ")}`] : []),
  ];
  const parts = [
    `You may change ${places.join(", ") || path}, with ${may.join(", ") || "nothing"}.`,
    ...conventionsOf(source),
  ];
  if (source.length > SOURCE_LIMIT)
    return `<screen path="${path}">\n${parts.join("\n")}\nThe file is long. Read it with studio_read.\n</screen>`;
  // A component of the app is one layer, unless it is what the task is about.
  const opened = component === undefined ? undefined : named(component);
  const isScreen = opened && screenOf(all)?.start === opened.start;
  const shown = viewOf(all, { component: isScreen ? undefined : component });
  const inside = (model.components ?? []).filter(
    (c) => usesIn(all.layers, c) > 0 && c !== opened,
  );
  const opens = component !== undefined && !isScreen;
  // As `tree` of the tools does it.
  const layers = shown.layers.map((layer) => {
    const { id, name, line, depth, scoped, fields } = layer;
    const has = layer.scope ?? scoped?.scope;
    const scope = has ?? fields.find((f) => f.unlock)?.unlock;
    const notes = {
      scope: scope === "definition" && opens ? undefined : scope,
      locked: has ? undefined : layer.locked,
      prop: layer.prop ?? scoped?.prop,
    };
    const told = Object.entries(notes)
      .filter(([, note]) => note)
      .map(([kind, note]) => ` [${kind}: ${note}]`);
    for (const [property, texts] of Object.entries(conditions[id] ?? {}))
      told.push(...texts.map((t) => ` [conditional: ${property} ${t}]`));
    return `${"  ".repeat(depth)}${id} ${name} :${line}${told.join("")}`;
  });
  return `<screen path="${path}" revision="${revision}">
${parts.join("\n")}

This is what studio_read would return now, so you can edit with this revision and these node IDs right away.${
    inside.length
      ? ` What is inside ${inside.map((c) => c.name).join(", ")} is not listed: open it with \`component\`.`
      : ""
  }

<layers>
${layers.join("\n")}
</layers>
<source>
${source}
</source>
</screen>`;
}
