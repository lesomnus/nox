import { StudioError, type AnyCommand } from "../client";
import type { EditCommand, Layer } from "../../../../tooling/catalog";
import { splitClassList } from "../source/classes";
import { moveCommands } from "../state/arrange";
import type { LayerChange } from "../state/compare";
import {
  getSession,
  getState,
  isMovable,
  isRemovable,
  nameOfLayer,
  removeLayers,
  run,
  runCode,
} from "../state/store";
import { pathTo } from "../state/tree";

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

/** What came to the classes of an element and what went, in words. */
export function classWords({ before, after }: LayerChange) {
  const [old, now] = [before, after].map((layer) => {
    const field = layer?.fields.find((f) => f.name === "className");
    // Classes that code chooses have no names here.
    return field && field.value === undefined && field.locked
      ? undefined
      : splitClassList(String(field?.value ?? ""));
  });
  if (!before || !after || !old || !now) return [];
  const said = (word: string, names: string[]) =>
    names.length
      ? [`${word} class${names.length > 1 ? "es" : ""} ${names.join(" ")}`]
      : [];
  return [
    ...said(
      "Added",
      now.filter((name) => !old.includes(name)),
    ),
    ...said(
      "Removed",
      old.filter((name) => !now.includes(name)),
    ),
  ];
}

/** Whether a change is about a tag, and what is inside of it is there in both versions. */
export const isTagOnly = (change: LayerChange) =>
  change.kind === "wrapped" ||
  !!change.open ||
  (change.kind === "changed" && !isWhole(change));

const nameIn = (tag: string) => /^<([\w$.-]*)/.exec(tag)![1];
/** An element with the opening tag it had before and with the children it has now. */
export function withOldTag(change: LayerChange, old: string, now: string) {
  const { before, after } = change;
  const tag = old.slice(before!.start, before!.openingEnd);
  // The agent can have used another component for the same things.
  const inside = now
    .slice(after!.openingEnd, after!.end)
    .replace(
      new RegExp(
        `</${nameIn(after!.opening).replaceAll(/[$.]/g, "\\$&")}(\\s*>)$`,
      ),
      (_, end: string) => `</${nameIn(tag)}${end}`,
    );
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

/** The properties that are not what they were, with the text among them. */
function changedIn({ before, after }: LayerChange) {
  const [was, is] = [before!, after!].map(
    (l) => new Map(l.fields.map((f) => [f.name, f])),
  );
  return [...new Set([...was.keys(), ...is.keys()])]
    .filter((name) => {
      const [a, b] = [was.get(name), is.get(name)];
      return a?.value !== b?.value || a?.source !== b?.source;
    })
    .map((name) => (name === "content" ? "the text" : name));
}
/**
 * What the button does. A draft can have come from several requests, and only knows what an
 * element was before all of them.
 */
export function whatItTakes(change: LayerChange, requests = 1) {
  const { kind } = change;
  if (kind === "added") return "Removes it with all that is inside.";
  if (kind === "wrapped") return "Removes it. What is inside stays.";
  if (kind === "removed") return "Puts it back as it was before this draft.";
  if (kind === "moved") return "Moves it back. What changed in it stays.";
  const names = changedIn(change);
  const what = names.length
    ? names.join(", ").replace(/, ([^,]*)$/, " and $1")
    : "its code";
  const all = requests > 1 ? ", also from earlier requests" : "";
  return `Resets ${what}: all that this draft changed on this element${all}.`;
}

/** Whether one change can be taken back while the others stay. */
export const canTakeBack = ({ kind, after, home, open }: LayerChange) =>
  // What is inside would go or be there twice.
  open
    ? false
    : kind === "moved"
      ? !!home && isMovable(after)
      : !(kind === "added" || kind === "wrapped") || isRemovable(after);

/**
 * Takes one change out of a draft that waits for review. It is an edit by hand in that draft, so
 * undo brings the change back, and Save and Discard are still about the whole draft.
 */
export async function takeBack(change: LayerChange, old: string) {
  const { kind, node, before, index } = change;
  const { client, document } = getSession();
  // The source of the layers that the change is about. The edit server can have another one.
  const { edit, model, selection, source: now } = getState();
  // The person did not select anything else. See `removeLayers`.
  const inside = (id: string) =>
    pathTo(model.layers, id).some((l) => l.id === node);
  if (kind === "added")
    return removeLayers(
      [node],
      selection.filter((id) => !inside(id)),
    );
  if (kind === "wrapped")
    return run([{ type: "unwrap", id: node }], {
      at: model.revision,
      summary: `Take back ${nameOfLayer(change.after!)}`,
    });
  const summary = `Take back a change of ${nameOfLayer(before!)}`;
  if (kind === "moved") {
    const { home } = change;
    const back = home
      ? moveCommands(model.layers, [node], {
          parent: home.node,
          index: home.index,
        })
      : [];
    return run(back, { at: model.revision, summary });
  }
  const commands: AnyCommand[] = [];
  /** A name that is not used any more is not imported either. */
  const importFor = (code: string) => {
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
  };
  if (kind === "removed") {
    const code = old.slice(before!.start, before!.end);
    importFor(code);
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
    importFor(code);
    commands.push({ type: "replace_range", range: range.id, code });
  }
  return runCode(commands, summary, model.revision, {
    // The next request is about something again.
    follow: kind === "removed" && !selection.length ? "new" : undefined,
  });
}
