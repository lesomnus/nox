import {
  insideProblem,
  type Project,
  type ScreenNode,
  type WireLayer,
} from "../../../../tooling/catalog";

/** A layer for the rules of the catalog and of HTML. */
export function placed(
  layer: WireLayer | undefined,
  { components }: Project,
): ScreenNode {
  if (!layer || layer.drawing || layer.fragment) return { name: "" };
  const { name } = layer;
  if (layer.local || layer.external) {
    const own =
      layer.project === undefined
        ? undefined
        : components.find((c) => c.id === layer.project);
    return { name: "", title: name, ...(own?.root && { root: own.root }) };
  }
  const as = layer.fields.find((f) => f.name === "as")?.value;
  return { name, ...(as !== undefined && { props: { as } }) };
}

/** What HTML does not allow in a file, whatever is in between, with how often. */
export function nestingOf(layers: readonly WireLayer[], project: Project) {
  const found = new Map<string, number>();
  const path: { layer: WireLayer; node: ScreenNode }[] = [];
  for (const layer of layers) {
    while (path.length && path.at(-1)!.layer.depth >= layer.depth) path.pop();
    const node = placed(layer, project);
    // A fragment is nothing on the page.
    const around = path.filter((p) => !p.layer.fragment).map((p) => p.node);
    const problem = insideProblem(node, around);
    if (problem) found.set(problem, (found.get(problem) ?? 0) + 1);
    path.push({ layer, node });
  }
  return found;
}
/** Commands that can put something where HTML does not allow it. A copy adds nothing new. */
export const places = new Set([
  "insert",
  "paste",
  "reparent",
  "wrap",
  "unwrap",
  "retag",
  "extract",
]);
