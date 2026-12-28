import {
  moduleOf,
  moduleOfFile,
  type Layer,
  type Model,
  type Project,
  type SourceComponent,
} from "../../../../tooling/catalog";
import { layerChanges, type LayerChange } from "./compare";
import { around } from "./component";
import { ruleChanges, type RuleChange } from "./rule-changes";

/*
 * What a draft changed that is not a layer of the canvas: something inside of a component that is
 * one layer there, and rules of style sheets. Both can be pointed at on the layers that look
 * different by them.
 */

/** A change that shows on layers which are the same as before. */
export type Elsewhere = {
  /** Like `subjectOf` of a change of a layer. */
  key: string;
  /** The layers of the canvas that show it. */
  nodes: string[];
  /** The file with the change. */
  path: string;
} & (
  | {
      kind: "inside";
      /** The component with the change. */
      name: string;
      changes: LayerChange[];
      rules: RuleChange[];
      /** What to look at in the component that the layers are uses of. */
      target: { node: string; key: string };
    }
  | { kind: "rule"; rule: RuleChange }
);
/** A file of a draft before and after it. */
export type FileVersions = {
  path: string;
  before: { source: string; model?: Model };
  after: { source: string; model?: Model };
};
export type Place = {
  /** What is on the canvas, which can be a part of its file. */
  view: Model;
  /** The files with code, the open one among them also if the draft does not change it. */
  files: readonly FileVersions[];
  sheets: readonly FileVersions[];
  project: Project;
  /** The component that is on the canvas, whose own changes have marks. */
  open?: SourceComponent;
  classesOf: (
    layer: Layer,
    file: FileVersions,
  ) => { path: string; name: string }[];
};

/** The component that an import of a file means. */
function exported({ components = [] }: Model, name: string) {
  const by = (name: string) =>
    components.find((c) => c.exports?.includes(name));
  // An import of the default can have any name.
  return by(name) ?? by("default");
}

type Part = {
  key: string;
  name: string;
  path: string;
  changes: LayerChange[];
  rules: { rule: RuleChange; node: string }[];
  /** The components that it uses, by one of the layers that do. */
  uses: Map<string, string>;
};

export function changesElsewhere({
  view,
  files,
  sheets,
  project,
  open,
  classesOf,
}: Place): Elsewhere[] {
  const rules = sheets.flatMap(({ path, before, after }) =>
    ruleChanges(before.source, after.source, path),
  );
  const parts = new Map<string, Part>();
  const byModule = new Map(files.map((f) => [moduleOfFile(f.path), f]));
  const keyOf = (path: string, { start }: SourceComponent) =>
    `${path}#${start}`;
  /** The component that a layer is a use of, if it is in one of the files. */
  const useOf = (layer: Layer, file: FileVersions) => {
    if (layer.local) {
      const { components = [] } = file.after.model ?? {};
      const own = components.find((c) => c.start === layer.definition?.start);
      return own && keyOf(file.path, own);
    }
    const from =
      layer.module && byModule.get(moduleOf(project, file.path, layer.module));
    const found =
      from && from.after.model && exported(from.after.model, layer.name);
    return found && from ? keyOf(from.path, found) : undefined;
  };
  const rulesFor = (layer: Layer, file: FileVersions) => {
    if (!rules.length) return [];
    const has = classesOf(layer, file);
    return rules.filter((r) =>
      has.some((c) => c.path === r.path && r.classes.includes(c.name)),
    );
  };
  for (const file of files) {
    const { path, before, after } = file;
    const { layers = [], components = [] } = after.model ?? {};
    for (const c of components)
      parts.set(keyOf(path, c), {
        ...{ key: keyOf(path, c), name: c.name, path },
        ...{ changes: [], rules: [], uses: new Map() },
      });
    const partAt = (at: number | undefined) => {
      const home = at === undefined ? undefined : around(components, at);
      return home && parts.get(keyOf(path, home));
    };
    for (const layer of layers) {
      const part = partAt(layer.start);
      if (!part) continue;
      const used = useOf(layer, file);
      if (used && !part.uses.has(used)) part.uses.set(used, layer.id);
      for (const rule of rulesFor(layer, file))
        if (!part.rules.some((r) => r.rule === rule))
          part.rules.push({ rule, node: layer.id });
    }
    if (!before.model || !after.model || before.source === after.source)
      continue;
    const known = new Set(before.model.components?.map((c) => c.name));
    const places = new Map(layers.map((l) => [l.id, l.start]));
    for (const change of layerChanges(before.model.layers, layers)) {
      const part = partAt(places.get(change.node));
      // Everything in a new component is new.
      if (part && known.has(part.name)) part.changes.push(change);
    }
  }

  const here = files.find((f) => f.path === view.file);
  if (!here) return [];
  const isOpen = open && keyOf(view.file, open);
  const inside = new Map<string, Elsewhere>();
  const ruled = new Map<string, Elsewhere>();
  for (const layer of view.layers) {
    for (const rule of rulesFor(layer, here)) {
      const key = `rule ${rule.path} ${rule.key}`;
      const known = ruled.get(key);
      if (known) known.nodes.push(layer.id);
      else
        ruled.set(key, {
          kind: "rule",
          ...{ key, rule, path: rule.path, nodes: [layer.id] },
        });
    }
    // The components that are part of what this one shows, with the way to them.
    const first = useOf(layer, here);
    const queue = first ? [{ key: first, through: "" }] : [];
    const seen = new Set<string | undefined>([isOpen]);
    for (let next; (next = queue.shift()); ) {
      const part = parts.get(next.key);
      if (!part || seen.has(next.key)) continue;
      seen.add(next.key);
      for (const [key, node] of part.uses)
        queue.push({ key, through: next.through || node });
      if (!part.changes.length && !part.rules.length) continue;
      const key = `inside ${part.path}#${part.name}`;
      const known = inside.get(key);
      if (known) known.nodes.push(layer.id);
      else
        inside.set(key, {
          kind: "inside",
          ...{ key, name: part.name, path: part.path, nodes: [layer.id] },
          changes: part.changes,
          rules: part.rules.map((r) => r.rule),
          target: next.through ? { node: next.through, key } : targetOf(part),
        });
    }
  }
  return [...inside.values(), ...ruled.values()];
}
function targetOf({ changes: [change], rules: [ruled] }: Part) {
  return change
    ? { node: change.node, key: changeKey(change) }
    : { node: ruled.node, key: `rule ${ruled.rule.path} ${ruled.rule.key}` };
}
/**
 * What a change is about, which stays the same while the draft goes on. Its place does not: the ID
 * of a layer is another one as soon as something before it comes or goes, and several that are gone
 * can have been in the same place.
 */
export const changeKey = ({ kind, before, node }: LayerChange) =>
  before ? `${kind} ${before.id}` : `new ${node}`;
