import { StudioError, type AnyCommand } from "../client";
import type { EditCommand, Layer } from "../../../../tooling/catalog";
import type { LayerChange } from "../state/marks";
import {
  getSession,
  getState,
  isRemovable,
  nameOfLayer,
  removeLayers,
  run,
  runCode,
} from "../state/store";

/** The names that a piece of JSX has to have imported, as components. */
const componentsIn = (code: string) => [
  ...new Set([...code.matchAll(/<([A-Z][\w$]*)/g)].map((m) => m[1])),
];

/** What a file imports by name: the local name and where it is from. */
export function importsOf(source: string) {
  const found = new Map<string, { module: string; name: string }>();
  for (const [, names, module] of source.matchAll(
    /import\s*(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g,
  ))
    for (const one of names.split(",")) {
      const [name, alias] = one.trim().split(/\s+as\s+/);
      if (name && !name.startsWith("type "))
        found.set(alias ?? name, { module, name });
    }
  return found;
}

const contentOf = (layer: Layer) =>
  layer.fields.find((f) => f.name === "content")?.value;
/** Whether a changed element is about more than its tag, since it has only text inside. */
export const isWhole = ({ before, after }: LayerChange) =>
  !after!.container ||
  (contentOf(before!) !== undefined && contentOf(after!) !== undefined);

/** An element with the opening tag it had before and with the children it has now. */
export function withOldTag(change: LayerChange, old: string, now: string) {
  const { before, after } = change;
  const tag = old.slice(before!.start, before!.openingEnd);
  const inside = now.slice(after!.openingEnd, after!.end);
  // Without children there is no closing tag that could stay.
  return isWhole(change) || tag.endsWith("/>") || !inside
    ? old.slice(before!.start, before!.end)
    : tag + inside;
}

/** Sets the properties of a layer to what they were, or nothing if one is more than a value. */
export function oldProperties({ node, before, after }: LayerChange) {
  const commands: EditCommand[] = [];
  const was = new Map(before!.fields.map((f) => [f.name, f]));
  for (const { name, value, locked, source } of after!.fields) {
    const old = was.get(name);
    if (
      old?.value === value &&
      old?.locked === locked &&
      old?.source === source
    )
      continue;
    if (locked || old?.locked || old?.source) return undefined;
    commands.push(
      old?.value === undefined
        ? { type: "unset", id: node, name }
        : { type: "set", id: node, name, value: old.value },
    );
  }
  return commands.length ? commands : undefined;
}

/** Whether one change can be taken back while the others stay. */
export const canTakeBack = ({ kind, after }: LayerChange) =>
  kind !== "moved" && (kind !== "added" || isRemovable(after));

/**
 * Takes one change out of a draft that waits for review. It is an edit by hand in that draft, so
 * undo brings the change back, and Save and Discard are still about the whole draft.
 */
export async function takeBack(change: LayerChange, old: string) {
  const { kind, node, before, index } = change;
  if (kind === "added") return removeLayers([node]);
  const { client, document } = getSession();
  const { edit, model } = getState();
  const now = edit.source;
  const summary = `Take back a change of ${nameOfLayer(before!)}`;
  const commands: AnyCommand[] = [];
  if (kind === "removed") {
    const code = old.slice(before!.start, before!.end);
    const [had, has] = [importsOf(old), importsOf(now)];
    for (const local of componentsIn(code)) {
      const from = had.get(local);
      if (from && !has.has(local))
        commands.push({
          type: "add_import",
          ...from,
          ...(from.name !== local && { alias: local }),
        });
    }
    commands.push({ type: "insert_jsx", id: node, code, index });
  } else {
    const task = edit.pendingTask!.id;
    const { ranges } = await client.call("document.ranges", { document, task });
    const range = ranges.find((r) => r.kind === "element" && r.node === node);
    // An agent without the permission for JSX has only set properties.
    const simple = range ? undefined : oldProperties(change);
    if (simple) return run(simple, { at: model.revision, summary });
    if (!range)
      throw new StudioError(
        "out_of_scope",
        "This one cannot be taken back alone. Change it by hand, or discard the draft.",
      );
    const code = withOldTag(change, old, now);
    commands.push({ type: "replace_range", range: range.id, code });
  }
  return runCode(commands, summary, model.revision);
}
