import type { Layer } from "../../../../tooling/catalog";
import { sayingOf, valueAt, type Part, type Side } from "../state/spacing";
import type { Value } from "../state/store";
import {
  changedRule,
  decidingRule,
  useClassRules,
  type ClassRule,
  type Declared,
} from "./class-rule";
import { cssOf, measure, previewStyle } from "./preview";

/* The rule of a style sheet that gives an element its padding or its gaps. */
const sides: readonly Side[] = ["top", "right", "bottom", "left"];
const names: ReadonlySet<string> = new Set([
  "padding",
  ...sides.map((side) => `padding-${side}`),
  ...["gap", "row-gap", "column-gap"],
]);
/** The declarations that can say a part: its own, and the one for all of them. */
const about = (part: Part) =>
  "gap" in part
    ? [part.gap === "x" ? "column-gap" : "row-gap", "gap"]
    : [`padding-${part.padding}`, "padding"];
/** What a rule says about a part. A later declaration wins. */
function saidIn(declared: readonly Declared[], part: Part) {
  const own = about(part);
  const last = declared.filter((d) => own.includes(d.name)).at(-1);
  return last && sayingOf(last, part);
}

/** Whether a part looks as a rule says. Undefined if only the app knows what the rule means. */
function matches(said: Value | undefined, shown: number) {
  const text = String(said ?? "");
  // They depend on the text or on what is around the element.
  if (/(?:\d(?:em|ex|ch|lh|ic|cap)|%)$/.test(text)) return undefined;
  const px = measure(/^[\d.]+px$/.test(text) ? parseFloat(text) : said);
  return px === undefined ? undefined : Math.abs(px - shown) < 0.5;
}

/**
 * Finds the rule that a padding or a gap comes from, given how large it is. None if it comes from
 * something that cannot be edited, such as a rule for a width. "unknown" until that can be told.
 */
export function useSpacingRules(layer: Layer) {
  const rules = useClassRules(layer, names);
  return (part: Part, shown: number) =>
    rules === "unknown"
      ? rules
      : decidingRule(
          rules.filter(({ rule }) => saidIn(rule.declared, part)),
          (declared) => [matches(saidIn(declared, part)!.value, shown)],
        );
}

/** What a rule says about a part, as it was written. */
export const wordIn = (rule: ClassRule, part: Part) =>
  saidIn(rule.declared, part)?.value;
/** What a rule says instead when a part gets another size. */
export function withSpacing(
  rule: ClassRule,
  part: Part,
  value: Value,
): Record<string, Value> {
  const said = saidIn(rule.declared, part)!;
  const css = (v: Value) =>
    typeof v === "number" ? (v ? `${v}px` : "0") : cssOf(v, "space");
  // The edit server gives a number its unit.
  return {
    [said.name]: valueAt(
      said,
      typeof value === "number" ? value : css(value),
      css,
    ),
  };
}

/** Draws a change of a rule on the element, until the style sheet has it. */
export function showSpacing(
  id: string,
  rule: ClassRule,
  values: Record<string, Value>,
) {
  const now = changedRule(rule, values);
  const parts: [string, Part][] = [
    ...sides.map((side): [string, Part] => [
      `padding${side[0].toUpperCase()}${side.slice(1)}`,
      { padding: side },
    ]),
    ["columnGap", { gap: "x" }],
    ["rowGap", { gap: "y" }],
  ];
  previewStyle(
    id,
    Object.fromEntries(
      parts.flatMap(([name, part]) => {
        const said = saidIn(now, part)?.value;
        return said === undefined ? [] : [[name, String(said)]];
      }),
    ),
  );
}
