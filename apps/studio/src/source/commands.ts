import type {
  EditCommand,
  NodeCommand,
  Project,
} from "../../../../tooling/catalog";
import { EditError } from "./error";
import { applyChanges, newlineOf, type Edited } from "./layout";
import { places } from "./nesting";
import { editSheet, isSheet } from "./sheet";
import type { Format } from "./style";
import { inspect, revision, ROOT } from "./tsx";

// IDs depend on the position in the file. `to` is null when the node no longer exists.
export type NodeRemap = { from: string; to: string | null };
// History belongs to the caller. The engine refuses it.
export type SourceCommand = { revision?: string } & (
  | EditCommand
  | { type: "undo" | "redo" }
);
/** What the engine has to know about the app. `file` is relative to its root. */
export type SourceOptions = {
  file?: string;
  format?: Format;
  project?: Project;
};
type Inspected = ReturnType<typeof inspect>;

function perform({ operations }: Inspected, command: NodeCommand) {
  const { id } = command;
  const scope = "scope" in command ? command.scope : undefined;
  switch (command.type) {
    case "set":
      return operations.set(id, command.name, command.value, command);
    case "unset":
      return operations.unset(id, command.name, command);
    case "class":
      return operations.classes(id, command, scope);
    case "list":
      return operations.list(id, command.name, command, command);
    case "insert":
      return operations.insert(
        id,
        command.name,
        command.index,
        scope,
        command.slot,
      );
    case "move":
      return operations.move(id, command.to, scope);
    case "reparent":
      return operations.reparent(
        id,
        command.parent,
        command.index,
        scope,
        command.slot,
      );
    case "wrap":
      return operations.wrap(
        id,
        command.name,
        command.to,
        scope,
        command.source,
      );
    case "unwrap":
      return operations.unwrap(id, scope);
    case "extract":
      return operations.extract(id, command.name, command);
    case "expose":
      return operations.expose(id, command.name, command.as, command);
    case "retag":
      return operations.retag(id, command.name, scope);
    case "paste":
      return operations.paste(
        id,
        command.source,
        command.index,
        scope,
        command.slot,
      );
    case "duplicate":
      return operations.duplicate(id, scope);
    case "remove":
      return operations.remove(id, scope);
    case "renumber":
      return operations.renumber(id);
    case "rule":
      throw new EditError(
        "unsupported_command",
        "This command does not edit the source.",
      );
  }
}

function flatten(commands: SourceCommand[], expected: string): NodeCommand[] {
  return commands.flatMap((command) => {
    if ((command.revision ?? expected) !== expected)
      throw new EditError(
        "stale_revision",
        "Source changed. Review the latest version before editing.",
      );
    switch (command.type) {
      case "batch":
        return flatten(command.commands, expected);
      case "set":
      case "unset":
      case "class":
      case "list":
      case "insert":
      case "move":
      case "reparent":
      case "wrap":
      case "unwrap":
      case "extract":
      case "expose":
      case "retag":
      case "paste":
      case "duplicate":
      case "remove":
      case "renumber":
      case "rule":
        return [command];
    }
    throw new EditError(
      "unsupported_command",
      "This command does not edit the source.",
    );
  });
}

// Follow every node of `before` to the node that starts at its new position.
function remap(before: Inspected, edited: Edited, after: Inspected) {
  const layers = new Map(after.model.layers.map((l) => [l.start, l]));
  return before.model.layers.map(({ id, name, start }): NodeRemap => {
    const at = edited.locate(start);
    const target = at === undefined ? undefined : layers.get(at);
    const kept = target?.name === name || edited.renamed === start;
    return { from: id, to: target && kept ? target.id : null };
  });
}

/** Lays out what an edit changed, the way it was laid out before. */
function arrange(
  before: Inspected,
  edited: Edited,
  read: (source: string) => Inspected,
): { edited: Edited; after: Inspected } {
  let after = read(edited.source);
  const { touched = [], fresh, written = [] } = edited;
  const styled = after.broken ? [] : after.restyle(written);
  let { locate } = edited;
  if (styled.length) {
    const next = applyChanges(edited.source, styled);
    const first = locate;
    locate = (at) => {
      const to = first(at);
      return to === undefined ? undefined : next.locate(to);
    };
    const isNew = (at: number) => fresh && fresh.start <= at && at < fresh.end;
    const ends = after
      .tidy()
      .starts.filter(isNew)
      .map((at) => next.locate(at)!);
    after = read(next.source);
    edited = {
      ...edited,
      source: next.source,
      locate,
      ...(ends.length && { fresh: { start: ends[0], end: ends.at(-1)! + 1 } }),
    };
  }
  if (after.broken || !(touched.length || fresh)) return { edited, after };
  // Elements are followed by their number, because layout never changes their order.
  const { starts } = after.tidy();
  const all = [...touched, ...touched.flatMap(before.tidy().around)];
  const numbers = (keep: (at: number) => boolean) =>
    all.flatMap((at) => {
      const to = locate(at);
      const number = to === undefined ? -1 : starts.indexOf(to);
      return number >= 0 && keep(at) ? [number] : [];
    });
  const { isTidy, isLong } = before.tidy();
  const tidy = numbers(isTidy);
  const long = numbers((at) => !isTidy(at) && !isLong(at));
  for (const at of edited.added ?? []) tidy.push(starts.indexOf(at));
  const range = edited.fresh;
  if (range)
    starts.forEach((at, i) => {
      if (range.start <= at && at < range.end) tidy.push(i);
    });
  for (let round = 0; round < 32; round++) {
    const { starts, arrange } = after.tidy();
    const at = (numbers: number[]) => new Set(numbers.map((i) => starts[i]));
    const changes = arrange(at(tidy), at(long));
    if (!changes.length) break;
    const next = read(applyChanges(after.source, changes).source);
    // Never expected. The edit is right without a layout as well.
    if (next.broken || next.tidy().starts.length !== starts.length) break;
    after = next;
  }
  const { starts: laid } = after.tidy();
  return {
    after,
    edited: {
      ...edited,
      source: after.source,
      locate(at) {
        const to = locate(at);
        return to === undefined ? undefined : laid[starts.indexOf(to)];
      },
    },
  };
}

// Every command refers to IDs of the original source, whatever the commands before it did.
export function applyBatch(
  source: string,
  commands: SourceCommand[],
  options?: SourceOptions,
) {
  const steps = flatten(commands, revision(source));
  if (isSheet(options?.file)) return editSheet(source, steps);
  if (steps.some((c) => c.type === "rule"))
    throw new EditError(
      "unsupported_command",
      "This command does not edit the source.",
    );
  const read = (source: string) => inspect(source, options?.file, options);
  let file = read(source);
  if (file.broken)
    throw new EditError(
      "syntax",
      "Fix the syntax errors in this file before editing.",
    );
  let code = source;
  let nodes = file.model.layers.map(
    ({ id }): NodeRemap => ({ from: id, to: id }),
  );
  /** Components that a step took the last use of. */
  const dropped = new Set<string>();
  /** The same for anything that is imported, as other files have their own. */
  const left = new Set<string>();
  const current = (id: string) => {
    if (id === ROOT) return id;
    const node = nodes.find((n) => n.from === id);
    if (!node)
      throw new EditError("unknown_node", "This component no longer exists.");
    if (node.to === null)
      throw new EditError("stale_node", "An earlier edit removed this node.");
    return node.to;
  };
  for (const step of steps) {
    const command = { ...step, id: current(step.id) };
    if (command.type === "move") command.to = current(command.to);
    if (command.type === "wrap" && command.to !== undefined)
      command.to = current(command.to);
    if (command.type === "reparent") command.parent = current(command.parent);
    let edited = perform(file, command);
    let next = file;
    // Swapping two equal siblings keeps the text but still moves the nodes.
    if (edited.source !== code)
      ({ edited, after: next } = arrange(file, edited, read));
    if (places.has(command.type) && next !== file) {
      const before = file.nesting();
      for (const [problem, count] of next.nesting())
        if (count > (before.get(problem) ?? 0))
          throw new EditError("unavailable_component", problem);
    }
    const moved = new Map(remap(file, edited, next).map((n) => [n.from, n.to]));
    nodes = nodes.map(({ from, to }) => ({
      from,
      to: to === null ? null : (moved.get(to) ?? null),
    }));
    if (edited.source !== code) {
      const unused = new Set(next.unused());
      for (const name of file.used()) if (unused.has(name)) dropped.add(name);
    }
    if (command.type === "extract" && command.module !== undefined) {
      const idle = file.idle();
      for (const name of next.idle()) if (!idle.includes(name)) left.add(name);
    }
    code = edited.source;
    file = next;
  }
  for (const name of left) {
    const now = read(code);
    if (now.idle().includes(name)) code = now.withoutAny(name);
  }
  // The steps together decide what is used, so that a layer can leave and come back.
  for (const name of dropped) code = read(code).without(name);
  return { source: code, nodes };
}

export const applyCommand = (
  source: string,
  command: SourceCommand,
  options?: SourceOptions,
) => applyBatch(source, [command], options).source;

/** The source of a new file with the component that an `extract` with a module is about. */
export function extractFile(
  source: string,
  {
    id,
    to,
    name,
    module,
    scope,
  }: Omit<Extract<NodeCommand, { type: "extract" }>, "type">,
  options?: SourceOptions,
) {
  const read = (source: string) => inspect(source, options?.file, options);
  const file = read(source);
  const edited = file.operations.extract(id, name, {
    ...{ to, scope },
    exported: true,
  });
  const { after } = arrange(file, edited, read);
  return (
    file.carried(id, to, module) + after.functionNamed(name) + newlineOf(source)
  );
}
