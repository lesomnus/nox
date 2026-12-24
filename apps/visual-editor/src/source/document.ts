import { inspect, revision } from "./tsx";
import type { Command } from "../../../../tooling/catalog";

export class Conflict extends Error {}
export class ScreenDocument {
  private undo: string[] = [];
  private redo: string[] = [];
  private current: string;
  constructor(
    private read: () => string,
    private write: (text: string) => void,
  ) {
    this.current = read();
  }
  commit(command: Command) {
    const disk = this.read();
    if (disk !== this.current) {
      this.undo = [];
      this.redo = [];
      this.current = disk;
    }
    if (command.revision !== revision(disk))
      throw new Conflict(
        "Source changed. Review the latest version before editing.",
      );
    const { type } = command;
    const fresh = type !== "undo" && type !== "redo";
    const history = type === "undo" ? this.undo : this.redo;
    let next: string | undefined;
    switch (command.type) {
      case "set":
        next = inspect(disk).edit(command.id, command.name, command.value);
        break;
      case "move":
        next = inspect(disk).move(command.id, command.to);
        break;
      case "insert":
        next = inspect(disk).insert(command.id, command.name);
        break;
      case "undo":
      case "redo":
        next = history.at(-1);
        break;
      default:
        throw new Error("Invalid edit");
    }
    if (next === undefined) throw new Error("No more changes to " + type);
    if (next !== disk) {
      this.write(next);
      if (fresh) this.redo = [];
      else history.pop();
      const destination = type === "undo" ? this.redo : this.undo;
      destination.push(disk);
      if (destination.length > 80) destination.shift();
      this.current = next;
    }
    return {
      revision: revision(next),
      undo: this.undo.length > 0,
      redo: this.redo.length > 0,
    };
  }
}
