import { lastOf } from "../source/array";
import { indexOf, parentOf } from "./tree";
import type { Layer, SourceComponent } from "../../../../tooling/catalog";
import type { Marker } from "../frame/given";

/** A place where a component shows elements that each use of it gives. */
export type Given = {
  name: string;
  start: number;
  /** The component has something else to show for a use that gives nothing. */
  fallback: boolean;
};

const elements =
  /([\w$]+)\??\s*:\s*(?:React\.)?(?:ReactNode|ReactElement|JSX\.Element)\b/g;

/** Finds `{children}` and the like. A type tells which other properties are elements. */
export function givenIn(
  source: string,
  { start, end }: Pick<SourceComponent, "start" | "end">,
): Given[] {
  const names = new Set(["children"]);
  for (const [, name] of source.matchAll(elements)) names.add(name);
  const code = source.slice(start, end);
  const found: Given[] = [];
  for (const match of code.matchAll(/\{\s*(?:props\.)?([\w$]+)\s*\}/g)) {
    const [text, name] = match;
    if (!names.has(name)) continue;
    // Parameters, shorthand properties and values of attributes look the same otherwise.
    const before = code.slice(0, match.index).trimEnd();
    const after = code.slice(match.index + text.length).trimStart();
    if (/[(=,:[?&|]$|\b(?:const|let|var|return)$/.test(before)) continue;
    if (/^[=:,);]/.test(after)) continue;
    const fallback = new RegExp(`(?<![\\w$.])${name}\\s*=(?!=|>)`).test(code);
    found.push({ name, start: start + match.index, fallback });
  }
  return found;
}

/** Something to show in these places, for a use that gives nothing. */
export const placeholdersOf = (given: readonly Given[]) =>
  Object.fromEntries(
    given
      .filter((g) => !g.fallback)
      .map(({ name }) => [name, { $nox: "slot", name } satisfies Marker]),
  );

/** The rows of Layers after which these places come, each with how deep it is. */
export function rowsOfGiven(
  layers: readonly Layer[],
  rows: readonly Layer[],
  given: readonly Given[],
) {
  const found = new Map<string, (Given & { depth: number })[]>();
  for (const place of given) {
    const around = lastOf(
      layers,
      (l) => l.start < place.start && place.start < l.end,
    );
    const last = lastOf(rows, (l) => l.start < place.start);
    if (!last) continue;
    // A container that is closed hides them with everything else in it.
    const closed =
      around &&
      (!rows.includes(around) ||
        (last === around &&
          layers[indexOf(layers, around.id) + 1]?.depth > around.depth &&
          layers[indexOf(layers, around.id) + 1].start < place.start));
    if (closed) continue;
    const depth = around
      ? around.depth + 1
      : (parentOf(layers, last.id)?.depth ?? -1) + 1;
    found.set(last.id, [...(found.get(last.id) ?? []), { ...place, depth }]);
  }
  return found;
}
