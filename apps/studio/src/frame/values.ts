import { flushSync } from "react-dom";
import type { Layer } from "../../../../tooling/catalog";
import { evaluatedModel } from "../client/screen";
import { overrideProps } from "./hook";
import { fibersOf, type Fiber } from "./instances";
import type { Drawn } from "./protocol";
import { hasStyle } from "./styles";

/*
 * Shows a value that only the component itself can turn into a look, such as the `variant` of a
 * Button or the text in it, before the file has it. React renders just that element again, with the
 * property that it will get. The next version of the screen brings the same one.
 */
type Given = { path: (string | number)[]; value: unknown };
type Shown = Given & { before: unknown };
/** By layer and path. */
let shown = new Map<string, Shown & { id: string }>();
/** Those that somebody wanted to see last, also while React is about to render them. */
let tried = new Map<string, Given & { id: string }>();
/** Those that this version of the screen threw with. */
let refused = new Map<string, unknown>();
/**
 * Tells whether the screen can have thrown because of these values. They are not in the file, so
 * nothing is wrong with that. Render the screen anew then, and it goes on without them.
 */
export function refuseValues() {
  if (!tried.size) return false;
  for (const [key, { value }] of tried) refused.set(key, value);
  tried = new Map();
  shown = new Map();
  found = new Map();
  return true;
}
/** The next version of the screen has other elements, which have what the file says. */
export function forgetValues() {
  tried = new Map();
  refused = new Map();
  shown = new Map();
  found = new Map();
}
/** What React shows for the layers with such a value. Looking for that takes a walk through all. */
let found = new Map<string, Fiber[]>();
/** React has two of each and swaps them. The one in use has what was shown last. */
function usesOf(container: Element, id: string) {
  const own = [...shown.values()].filter((s) => s.id === id);
  const now = own.length
    ? found
        .get(id)
        ?.map((fiber) =>
          [fiber, fiber.alternate].find(
            (f) => f?.return && own.every((s) => at(f, s.path) === s.value),
          ),
        )
    : undefined;
  const uses = now?.every((f) => !!f)
    ? (now as Fiber[])
    : (fibersOf(container, new Set([id])).get(id) ?? []);
  found.set(id, uses);
  return uses;
}

const at = (fiber: Fiber, path: readonly (string | number)[]) =>
  path.reduce<unknown>(
    (value, key) => (value as Record<string | number, unknown> | null)?.[key],
    fiber.memoizedProps,
  );
/** Text between tags as JSX reads it. */
const spoken = (text: string) =>
  text
    .split("\n")
    .map((line, i) => (i ? line.trimStart() : line))
    .map((line, i, all) => (i < all.length - 1 ? line.trimEnd() : line))
    .filter(Boolean)
    .join(" ");

/** What a command gives to its element, unless a style shows that already or only the file can. */
function givenBy(command: Drawn, layers: readonly Layer[]): Given | undefined {
  if (command.type !== "set" && command.type !== "unset") return;
  const { id, name } = command;
  if (command.path || name === "className") return;
  const layer = layers.find((l) => l.id === id);
  const field = layer?.fields.find((f) => f.name === name);
  if (!layer || !field || field.locked) return;
  const value = command.type === "set" ? command.value : undefined;
  if (typeof value === "object") return;
  const part = /^content(?:\.(\d+))?$/.exec(name);
  if (part)
    return typeof value === "string"
      ? {
          path: ["children", ...(part[1] ? [Number(part[1])] : [])],
          value: spoken(value),
        }
      : undefined;
  // A text can be an address, or something else that means nothing until all of it is there.
  if (field.kind === "text") return;
  if (value !== undefined && hasStyle(layer.name, field, value)) return;
  return { path: [name], value };
}

/**
 * Shows these values and takes back the ones of the last time that are not among them. In an effect
 * of React, which is `rendering` then, they are there as soon as that is done.
 */
export function showValues(
  container: Element,
  commands: readonly Drawn[],
  rendering: boolean,
) {
  const override = overrideProps();
  if (!override) return;
  const layers = commands.length ? (evaluatedModel()?.layers ?? []) : [];
  const wanted = new Map<string, Given & { id: string }>();
  for (const command of commands) {
    if (!("name" in command)) continue;
    const key = JSON.stringify([command.id, command.name]);
    // The last one wins.
    wanted.delete(key);
    const given = givenBy(command, layers);
    if (given && !(refused.has(key) && refused.get(key) === given.value))
      wanted.set(key, { ...given, id: command.id });
  }
  tried = wanted;
  const changes = [
    ...[...shown].filter(([key]) => !wanted.has(key)),
    ...[...wanted].filter(([key, { value }]) => {
      const last = shown.get(key);
      return !last || last.value !== value;
    }),
  ];
  if (!changes.length) return;
  const ids = new Set(changes.map(([, c]) => c.id));
  // With many layers selected, one walk is less than one for each.
  const fibers =
    ids.size > 1
      ? fibersOf(container, ids)
      : new Map([...ids].map((id) => [id, usesOf(container, id)]));
  const next = new Map([...shown].filter(([key]) => wanted.has(key)));
  const apply = () => {
    for (const [key, change] of changes) {
      const last = shown.get(key);
      const back = !wanted.has(key);
      for (const fiber of fibers.get(change.id) ?? []) {
        const now = at(fiber, change.path);
        // Whatever rendered since then knows better.
        if (back && now !== last!.value) continue;
        // Code decides about it, or the text is not where it was.
        if (!last && change.path[0] === "children" && typeof now !== "string")
          continue;
        if (!back)
          next.set(key, { ...change, before: last ? last.before : now });
        override(fiber, change.path, back ? last!.before : change.value);
      }
    }
  };
  if (rendering) apply();
  else flushSync(apply);
  // The screen can have thrown with them.
  if (tried === wanted) shown = next;
}
