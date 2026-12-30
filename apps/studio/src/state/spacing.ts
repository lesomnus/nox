import type { Layer, Property } from "../../../../tooling/catalog";
import { partName, rulesOf } from "./parts";
import { wordOfSide, wordsOf } from "./shorthand";
import type { Value } from "./store";

export type Side = "top" | "right" | "bottom" | "left";
export type Part =
  | { padding: Side }
  /** The gaps along an axis: between columns for `x`. */
  | { gap: "x" | "y" };
/** The place that decides about a side or a gap. */
export type Spot = {
  /** The property to write. */
  name: string;
  /** The words of a shorthand such as `8px 24px`, and the one this is about. */
  words: string[];
  at: number;
  value: Value | undefined;
  /** Code decides about it. */
  locked: boolean;
};

const upper = (side: Side) => side[0].toUpperCase() + side.slice(1);
/** What a property says about a part, from the most specific one to the one for everything. */
const ladder = (part: Part): readonly [own: string, ...string[]] =>
  "gap" in part
    ? [part.gap === "x" ? "columnGap" : "rowGap", "gap"]
    : [
        `padding${upper(part.padding)}`,
        part.padding === "left" || part.padding === "right"
          ? "paddingX"
          : "paddingY",
        "padding",
      ];

/** Which of `count` words of a property is about a part. */
function wordAt(name: string, part: Part, count: number) {
  if (count < 2) return 0;
  if ("gap" in part) return part.gap === "x" ? 1 : 0;
  // CSS starts a side of its own over with the start and the end.
  if (/[XY]$/.test(name))
    return part.padding === "right" || part.padding === "bottom" ? 1 : 0;
  return wordOfSide(upper(part.padding), count);
}
const spotOf = ({ name, value, locked }: Property, part: Part): Spot => {
  const words = typeof value === "string" ? wordsOf(value) : [];
  const at = wordAt(name, part, words.length);
  return {
    ...{ name, words, at },
    value: words.length > 1 ? words[at] : (value as Value | undefined),
    locked: locked !== undefined,
  };
};

/** What a declaration of a style sheet says about a part. */
export const sayingOf = (
  { name, value }: { name: string; value: string },
  part: Part,
) => spotOf({ name, kind: "text", value } as Property, part);

export type Has = {
  /** Whether a value is what the element has. */
  fits: (value: Value) => boolean;
  /** Whether the other sides have the same. */
  alike: boolean;
};
/**
 * Where the padding of a side or a gap comes from. What `style` says wins over the properties of
 * a component, and those over classes. More than one place can say something, and a style sheet can
 * win over all of them, so it is the first one that says what the element has. If none does, a new
 * property for this side has to win, and it changes nothing else.
 */
export function spotFor(
  layer: Layer,
  part: Part,
  { fits, alike }: Has = { fits: () => true, alike: true },
): Spot {
  const names = ladder(part);
  const styles = names.map((name) => partName("style", name));
  const field = (name: string) => layer.fields.find((f) => f.name === name);
  const said = [...styles, ...names].flatMap((name) => field(name) ?? []);
  const isSet = (f: Property) =>
    f.value !== undefined || f.locked !== undefined;
  const spots = [
    ...said.filter((f) => isSet(f) && f.utility === undefined),
    ...said.filter((f) => isSet(f) && f.utility !== undefined),
  ].map((f) => spotOf(f, part));
  const found = spots.find((s) => s.locked || fits(s.value!));
  if (found) return found;
  // A rule for narrow elements decides now. What is edited is said by whoever began the edit.
  if (spots.length && rulesOf(layer).length) return spots[0];
  // A class can win over the properties of a component, and nothing wins over its `style`.
  const styled =
    !layer.html &&
    (field("className")?.value !== undefined ||
      spots.some((s) => s.name.startsWith("style/")));
  const name = alike && !spots.length ? names.at(-1)! : names[0];
  const known = field(name) ? name : names.at(-1)!;
  return {
    name: styled ? partName("style", name) : known,
    ...{ words: [], at: 0, value: undefined },
    locked: !styled && field(known)?.locked !== undefined,
  };
}
/** What to write for another value there. The rest of a shorthand stays as it is. */
export function valueAt(
  { words, at }: Spot,
  value: Value,
  css: (value: Value) => string = (v) =>
    typeof v === "number" ? (v ? `${v}px` : "0") : String(v),
): Value {
  if (words.length < 2) return value;
  return words.map((word, i) => (i === at ? css(value) : word)).join(" ");
}
