import type { AnyCommand } from "./protocol";
import type { Problem } from "./session";

/** An edit that was not made. */
export type Refusal = {
  problem: Problem;
  /** Somebody else changed the same thing. */
  outside: boolean;
  /** The version that the edit was made for. */
  base: string;
  commands: readonly AnyCommand[];
  /** What it was going to do. */
  said?: string;
  /** What `commands` are about if they are not about layers of the open file. */
  sheet?: string;
  /** A drag that goes on. Whoever holds the pointer sees that it ends. */
  dragged: boolean;
  /** The edit, to tell it from others. */
  edit?: object;
  /** Makes it again. */
  again?: () => Promise<unknown>;
  /** The read-only document that it would replace, if the person may decide that. */
  overwrites?: string;
};
type Kept = Refusal & { count: number };
type Clash = (one: readonly string[], other: readonly string[]) => boolean;
/** What a layer of one version is called in another, or null if that is not known. */
type Way = (base: string, id: string) => string | null;

const idOf = (command: AnyCommand) =>
  "id" in command ? command.id : undefined;
const isValue = (command: AnyCommand) =>
  ["set", "unset", "class"].includes(command.type);
const namesIn = (command: Extract<AnyCommand, { type: "class" }>) => [
  ...(command.add ?? []),
  ...(command.remove ?? []),
];

/** Whether two commands for the same layer are about the same property. */
export function isAlike(a: AnyCommand, b: AnyCommand, clash: Clash): boolean {
  if (a.type === "class" && b.type === "class") {
    const [one, other] = [namesIn(a), namesIn(b)];
    return one.some((name) => other.includes(name)) || clash(one, other);
  }
  // Somebody wrote the whole list.
  if (a.type === "class") return "name" in b && b.name === "className";
  if (b.type === "class") return isAlike(b, a, clash);
  if (!isValue(a) || !isValue(b)) return a.type === b.type;
  if (!("name" in a) || !("name" in b) || a.name !== b.name) return false;
  const [one, other] = [a, b].map((c) => ("path" in c && c.path) || []);
  return one.every((key, i) => i >= other.length || key === other[i]);
}

/**
 * The edits that were not made, until the person dismisses them or does the same again. An edit of
 * something else says nothing about whether anyone has seen it.
 */
export class Refusals {
  private kept: Kept[] = [];
  private count = 0;

  /** How many there were so far, for `since`. */
  get mark() {
    return this.count;
  }
  get last() {
    return this.kept.at(-1);
  }
  get said() {
    return this.kept.flatMap(({ said }) => said ?? []);
  }

  add(refusal: Refusal) {
    this.kept.push({ ...refusal, count: ++this.count });
  }

  /** Forgets what is done again now. What is left of an edit of several properties stays. */
  again(
    commands: readonly AnyCommand[],
    clash: Clash,
    way: Way,
    sheet?: string,
  ) {
    this.kept = this.kept.flatMap((refusal) => {
      if (refusal.sheet !== sheet) return [refusal];
      const isDone = (old: AnyCommand) => {
        const id = idOf(old);
        const now = id && !sheet ? way(refusal.base, id) : id;
        return commands.some(
          (c) => (!!sheet || now === idOf(c)) && isAlike(old, c, clash),
        );
      };
      const left = refusal.commands.filter((c) => !isDone(c));
      if (left.length === refusal.commands.length) return [refusal];
      return left.length && left.every(isValue)
        ? [{ ...refusal, commands: left }]
        : [];
    });
  }

  /** Takes back those after a `mark`, for whoever tells about them in another way. */
  since(mark: number) {
    const found = this.kept.filter((r) => r.count > mark);
    this.kept = this.kept.filter((r) => r.count <= mark);
    return found;
  }
  /** Forgets those of which `isDone` says that the file has what they were going to do. */
  settle(isDone: (refusal: Refusal) => boolean) {
    this.kept = this.kept.filter((r) => r.sheet || !isDone(r));
  }
  /** Takes those out that only wait for somebody to say that a read-only file may be replaced. */
  takeOverwrites() {
    const found = this.kept.filter((r) => r.overwrites && r.again);
    this.kept = this.kept.filter((r) => !found.includes(r));
    return found;
  }
  forget(edit: object) {
    this.kept = this.kept.filter((r) => r.edit !== edit);
  }
  clear() {
    this.kept = [];
  }
}
