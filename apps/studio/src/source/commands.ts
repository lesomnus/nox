import type { EditCommand, NodeCommand } from "../../../../tooling/catalog";
import { EditError } from "./error";
import type { Edited } from "./layout";
import { inspect, revision } from "./tsx";

// IDs depend on the position in the file. `to` is null when the node no longer exists.
export type NodeRemap = { from: string; to: string | null };
// History belongs to the caller. The engine refuses it.
export type SourceCommand = { revision?: string } & (
  | EditCommand
  | { type: "undo" | "redo" }
);
type Inspected = ReturnType<typeof inspect>;

function perform({ operations }: Inspected, command: NodeCommand) {
  switch (command.type) {
    case "set":
      return operations.set(command.id, command.name, command.value, command);
    case "unset":
      return operations.unset(command.id, command.name, command);
    case "list":
      return operations.list(command.id, command.name, command, command);
    case "insert":
      return operations.insert(command.id, command.name, command.index);
    case "move":
      return operations.move(command.id, command.to);
    case "reparent":
      return operations.reparent(command.id, command.parent, command.index);
    case "wrap":
      return operations.wrap(command.id, command.name, command.to);
    case "unwrap":
      return operations.unwrap(command.id);
    case "retag":
      return operations.retag(command.id, command.name);
    case "paste":
      return operations.paste(command.id, command.source, command.index);
    case "duplicate":
      return operations.duplicate(command.id);
    case "remove":
      return operations.remove(command.id);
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
      case "list":
      case "insert":
      case "move":
      case "reparent":
      case "wrap":
      case "unwrap":
      case "retag":
      case "paste":
      case "duplicate":
      case "remove":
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

// Every command refers to IDs of the original source, whatever the commands before it did.
export function applyBatch(source: string, commands: SourceCommand[]) {
  const steps = flatten(commands, revision(source));
  let file = inspect(source);
  if (file.broken)
    throw new EditError(
      "syntax",
      "Fix the syntax errors in this file before editing.",
    );
  let code = source;
  let nodes = file.model.layers.map(
    ({ id }): NodeRemap => ({ from: id, to: id }),
  );
  const current = (id: string) => {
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
    const edited = perform(file, command);
    // Swapping two equal siblings keeps the text but still moves the nodes.
    const next = edited.source === code ? file : inspect(edited.source);
    const moved = new Map(remap(file, edited, next).map((n) => [n.from, n.to]));
    nodes = nodes.map(({ from, to }) => ({
      from,
      to: to === null ? null : (moved.get(to) ?? null),
    }));
    code = edited.source;
    file = next;
  }
  return { source: code, nodes };
}

export const applyCommand = (source: string, command: SourceCommand) =>
  applyBatch(source, [command]).source;
