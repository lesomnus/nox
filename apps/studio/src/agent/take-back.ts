import {
  readTask,
  StudioError,
  type AnyCommand,
  type TaskWithDrafts,
} from "../client";
import type { EditCommand, Layer } from "../../../../tooling/catalog";
import { classChanges, splitClassList } from "../source/classes";
import { moveCommands } from "../state/arrange";
import { isRetagged, type LayerChange } from "../state/compare";
import type { Elsewhere } from "../state/elsewhere";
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
/** The classes of an element before and after, or nothing where code chooses them. */
function classesOf({ before, after }: LayerChange) {
  if (!before || !after) return undefined;
  const [old, now] = [before, after].map((layer) => {
    const field = layer.fields.find((f) => f.name === "className");
    return field?.locked || field?.source
      ? undefined
      : splitClassList(String(field?.value ?? ""));
  });
  return old && now && { old, now };
}
const named = (names: readonly string[]) =>
  `class${names.length > 1 ? "es" : ""} ${names.join(" ")}`;
/** The classes that came to an element and those that went. */
function classDiff(change: LayerChange) {
  const { old = [], now = [] } = classesOf(change) ?? {};
  return {
    came: now.filter((name) => !old.includes(name)),
    went: old.filter((name) => !now.includes(name)),
  };
}
/** The same in words. */
export function classWords(change: LayerChange) {
  const { came, went } = classDiff(change);
  return [
    ...(came.length ? [`Added ${named(came)}`] : []),
    ...(went.length ? [`Removed ${named(went)}`] : []),
  ];
}
/**
 * Takes the classes that came and brings back those that went, or nothing if the draft changed
 * more than the classes of the element. Any other class that it has by then stays.
 */
export function oldClasses(change: LayerChange): EditCommand[] | undefined {
  const { kind, node, before, after } = change;
  const found = kind === "changed" ? classesOf(change) : undefined;
  if (!found) return undefined;
  const rest = (layer: Layer) =>
    layer.opening
      .replace(
        /\sclassName=(?:"[^"]*"|'[^']*'|\{\s*(?:"[^"]*"|'[^']*')\s*\})/,
        "",
      )
      .replace(/\s+/g, "");
  if (rest(before!) !== rest(after!)) return undefined;
  if (contentOf(before!) !== contentOf(after!)) return undefined;
  const steps = classChanges(found.now, found.old);
  if (!steps?.length) return undefined;
  return steps.map((step) => ({ type: "class", id: node, ...step }));
}

/** Whether a change is about a tag, and what is inside of it is there in both versions. */
export const isTagOnly = (change: LayerChange) =>
  change.kind === "wrapped" ||
  !!change.open ||
  (change.kind === "changed" && !change.whole);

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
  return change.whole || tag.endsWith("/>") || !inside
    ? old.slice(before!.start, before!.end)
    : tag + inside;
}

/** Sets the properties of a layer to what they were, or nothing if one is more than a value. */
export function oldProperties(change: LayerChange) {
  const { node, before, after } = change;
  if (isRetagged(change)) return undefined;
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
    if (name === "className") {
      const { old: list, now } = classesOf({ before, after } as LayerChange)!;
      const steps = classChanges(now, list);
      if (steps?.length) {
        for (const step of steps)
          commands.push({ type: "class", id: node, ...step });
        continue;
      }
    }
    commands.push(
      old?.value === undefined
        ? { type: "unset", id: node, name }
        : { type: "set", id: node, name, value: old.value },
    );
  }
  return commands.length ? commands : undefined;
}

const isText = (name: string) => /^content(\.|$)/.test(name);
const cut = (text: string) =>
  text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text;
/** The text of an element as a person knows it, or the code for it. */
function textOf({ fields }: Layer) {
  const text = fields.find((f) => f.name === "content");
  if (text?.locked) return cut(text.locked);
  const words = String(text?.value ?? "").trim();
  return words && `“${cut(words)}”`;
}
/** The properties that are not what they were, with the text among them. */
function changedIn({ before, after }: LayerChange) {
  const [was, is] = [before!, after!].map(
    (l) => new Map(l.fields.map((f) => [f.name, f])),
  );
  const names = [...new Set([...was.keys(), ...is.keys()])].filter((name) => {
    const [a, b] = [was.get(name), is.get(name)];
    return (
      a?.value !== b?.value ||
      a?.source !== b?.source ||
      (isText(name) && a?.locked !== b?.locked)
    );
  });
  return [...new Set(names.map((name) => (isText(name) ? "the text" : name)))];
}
const listed = (names: readonly string[]) =>
  names.join(", ").replace(/, ([^,]*)$/, " and $1");
/** What else is different in a layer that moved. */
export const besideMove = (
  change: LayerChange,
  changes: readonly LayerChange[],
) =>
  change.kind === "moved" &&
  changes.find((c) => c.kind === "changed" && c.node === change.node);

/**
 * What the button does. A draft can have come from several requests, and only knows what an
 * element was before all of them.
 */
export function whatItTakes(
  change: LayerChange,
  requests = 1,
  changes: readonly LayerChange[] = [],
) {
  const { kind, before } = change;
  if (kind === "added") return "Removes it with all that is inside.";
  if (kind === "wrapped") return "Removes it. What is inside stays.";
  if (kind === "removed") return "Puts it back as it was before this draft.";
  if (kind === "moved") {
    const other = besideMove(change, changes);
    const names = other ? changedIn(other) : [];
    return names.length
      ? `Moves it back. What changed in it stays: ${listed(names)}.`
      : "Moves it back. What changed in it stays.";
  }
  const all = requests > 1 ? ", also from earlier requests" : "";
  const stays = changes.some(
    (c) => c.kind === "moved" && c.node === change.node,
  )
    ? " It stays where it is now."
    : "";
  if (oldClasses(change)) {
    const { came, went } = classDiff(change);
    const does = [
      ...(came.length ? [`takes away ${named(came)}`] : []),
      ...(went.length ? [`puts back ${named(went)}`] : []),
    ].join(" and ");
    const what = does
      ? `${does[0].toUpperCase()}${does.slice(1)}`
      : "Puts the classes back in order";
    return `${what}: all that this draft changed on this element${all}.${stays}`;
  }
  const names = changedIn(change);
  const old = names.includes("the text") && textOf(before!);
  const what = names.length
    ? // The text is the last one, because its words follow.
      listed([
        ...names.filter((n) => n !== "the text"),
        ...(names.includes("the text")
          ? [old ? `the text to ${old}` : "the text"]
          : []),
      ])
    : "its code";
  const does = isRetagged(change)
    ? `Changes it back to ${before!.name}${names.length ? ` and resets ${what}` : ""}`
    : `Resets ${what}`;
  return `${does}: all that this draft changed on this element${all}.${stays}`;
}

/** Whether one change can be taken back while the others stay. */
export const canTakeBack = ({ kind, after, home, open }: LayerChange) =>
  // What is inside would go or be there twice.
  open
    ? false
    : kind === "moved"
      ? !!home && isMovable(after)
      : !(kind === "added" || kind === "wrapped") || isRemovable(after);

const IMPORT = /import\s[^;"']*?from\s*["'][^"']+["'];?/g;
/** What to import no longer when a draft gets another text, if only the draft had it. */
export function leftOver(
  old: string,
  now: string,
  next: string,
): (AnyCommand & { type: "remove_import" })[] {
  const had = importsOf(old);
  const uses = (source: string, name: string) =>
    new RegExp(`(?<![\\w$])${name.replaceAll("$", "\\$")}(?![\\w$])`).test(
      source.replace(IMPORT, ""),
    );
  return [...importsOf(now)]
    .filter(([name]) => !had.has(name) && uses(now, name) && !uses(next, name))
    .map(([local, { module, name }]) => ({
      type: "remove_import",
      module,
      name,
      ...(name !== local && { alias: local }),
    }));
}

/**
 * Takes one rule of a style sheet out of a draft that waits for review, as one edit by hand in it.
 * `code` is the whole text with the rule as it was.
 */
export async function takeBackRule(
  { path, rule }: Elsewhere & { kind: "rule" },
  { id: task }: TaskWithDrafts,
  now: string,
  code: string,
) {
  const { client } = getSession();
  const { files } = await readTask(client, task);
  const file = files.find((f) => f.path === path);
  if (file?.source !== now)
    throw new StudioError(
      "revision_conflict",
      "The draft has changed since. Try again.",
    );
  const { document, revision } = file;
  const { seq } = await client.call("task.amend", {
    task,
    summary: `Take back a change of ${rule.selector}`,
    edits: [{ document, revision, type: "replace_sheet", code }],
  });
  await client.reached(seq);
}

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
  /** Imports that nothing needs any more with another text in place of the element. */
  const without = (code: string) => {
    const { start, end } = change.after!;
    return leftOver(old, now, now.slice(0, start) + code + now.slice(end));
  };
  if (kind === "added")
    return removeLayers(
      [node],
      selection.filter((id) => !inside(id)),
      without(""),
    );
  if (kind === "wrapped") {
    const { openingEnd, end } = change.after!;
    const summary = `Take back ${nameOfLayer(change.after!)}`;
    const unwrap = { type: "unwrap", id: node } as const;
    const unused = without(
      now.slice(openingEnd, end).replace(/<\/[^<>]*>$/, ""),
    );
    return unused.length
      ? runCode([unwrap, ...unused], summary, model.revision)
      : run([unwrap], { at: model.revision, summary });
  }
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
    const classes = oldClasses(change);
    if (classes) return run(classes, { at: model.revision, summary });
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
    commands.push(...without(code));
  }
  return runCode(commands, summary, model.revision, {
    // The next request is about something again.
    follow: kind === "removed" && !selection.length ? "new" : undefined,
  });
}
