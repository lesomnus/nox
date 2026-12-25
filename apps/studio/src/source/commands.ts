import type { Command } from "../../../../tooling/catalog";
import { EditError } from "./error";
import type { Edited } from "./structure";
import { inspect, revision } from "./tsx";

// IDs depend on the position in the file. `to` is null when the node no longer exists.
export type NodeRemap = { from: string; to: string | null };
type WithoutRevision<T> = T extends unknown
  ? Omit<T, "revision"> & { revision?: string }
  : never;
export type SourceCommand = WithoutRevision<Command>;
type Inspected = ReturnType<typeof inspect>;

function perform({ operations }: Inspected, command: SourceCommand) {
  switch (command.type) {
    case "set":
      return operations.set(command.id, command.name, command.value);
    case "insert":
      return operations.insert(command.id, command.name);
    case "move":
      return operations.move(command.id, command.to);
  }
  throw new EditError(
    "unsupported_command",
    "This command does not edit the source.",
  );
}

// Follow every node of `before` to the node that starts at its new position.
function remap(before: Inspected, edited: Edited, after: Inspected) {
  const ids = new Map([...after.starts].map(([id, start]) => [start, id]));
  return before.model.layers.map(({ id, name }): NodeRemap => {
    const to = ids.get(edited.locate(before.starts.get(id)!));
    const same = after.model.layers.find((l) => l.id === to)?.name === name;
    return { from: id, to: to !== undefined && same ? to : null };
  });
}

// Every command refers to IDs of the original source, whatever the commands before it did.
export function applyBatch(source: string, commands: SourceCommand[]) {
  const expected = revision(source);
  if (commands.some((c) => (c.revision ?? expected) !== expected))
    throw new EditError(
      "stale_revision",
      "Source changed. Review the latest version before editing.",
    );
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
  for (const command of commands) {
    const edited = perform(
      file,
      command.type === "move"
        ? { ...command, id: current(command.id), to: current(command.to) }
        : command.type === "set" || command.type === "insert"
          ? { ...command, id: current(command.id) }
          : command,
    );
    // Swapping two equal siblings keeps the text but still moves the nodes.
    const next = edited.source === code ? file : inspect(edited.source);
    const step = new Map(remap(file, edited, next).map((n) => [n.from, n.to]));
    nodes = nodes.map(({ from, to }) => ({
      from,
      to: to === null ? null : (step.get(to) ?? null),
    }));
    code = edited.source;
    file = next;
  }
  return { source: code, nodes };
}

export const applyCommand = (source: string, command: SourceCommand) =>
  applyBatch(source, [command]).source;
