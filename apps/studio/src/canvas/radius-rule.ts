import type { Layer } from "../../../../tooling/catalog";
import {
  corners,
  cornersOf,
  joinCorners,
  type Corner,
} from "../state/shorthand";
import type { Value } from "../state/store";
import {
  changedRule,
  decidingRule,
  useClassRules,
  type ClassRule,
  type Declared,
} from "./class-rule";
import { cssOf, measure, previewStyle } from "./preview";

/* The rule of a style sheet that rounds an element. */
const WHOLE = "border-radius";
const kebab: Record<Corner, string> = {
  TopLeft: "border-top-left-radius",
  TopRight: "border-top-right-radius",
  BottomRight: "border-bottom-right-radius",
  BottomLeft: "border-bottom-left-radius",
};
const names: ReadonlySet<string> = new Set([WHOLE, ...Object.values(kebab)]);

type Radius = string | number | undefined;
/** The corners as a rule says them. A later declaration wins. */
export function radiiIn(declared: readonly Declared[]): Radius[] {
  let radii: Radius[] = corners.map(() => undefined);
  for (const { name, value } of declared)
    if (name === WHOLE) radii = cornersOf(value) ?? corners.map(() => value);
    else
      radii = radii.map((r, i) =>
        kebab[corners[i]] === name ? (cornersOf(value)?.[0] ?? value) : r,
      );
  return radii;
}
/** Whether a corner looks as a rule says. Undefined if only the app knows what the rule means. */
function matches(said: Radius, shown: string) {
  if (said === undefined) return parseFloat(shown) === 0;
  if (said === shown) return true;
  const px = measure(said, "radius");
  if (px !== undefined)
    return shown.endsWith("px") && Math.abs(px - parseFloat(shown)) < 0.5;
  return /%$/.test(String(said)) ? false : undefined;
}

/**
 * The rule that an element has its radius from, given how it looks. None if it comes from
 * something that cannot be edited, such as a rule for a width. "unknown" until that can be told.
 */
export function useRadiusRule(
  layer: Layer,
  shown: readonly string[] | undefined,
): ClassRule | "unknown" | undefined {
  const rules = useClassRules(layer, names);
  if (rules === "unknown") return rules;
  return (
    shown &&
    decidingRule(rules, (declared) =>
      radiiIn(declared).map((r, at) => matches(r, shown[at])),
    )
  );
}

/** What a rule says instead when one corner or all of them get another radius. */
export function withRadius(
  { declared }: Pick<ClassRule, "declared">,
  value: string | number,
  corner?: Corner,
): Record<string, Value | undefined> {
  const said = declared.map((d) => d.name);
  // The edit server gives a number its unit.
  const css = (value: string | number) =>
    typeof value === "number" ? value : cssOf(value, "radius");
  const written = css(value);
  if (!corner)
    return {
      ...Object.fromEntries(
        said.filter((n) => n !== WHOLE).map((n) => [n, undefined]),
      ),
      [WHOLE]: written,
    };
  const whole = said.lastIndexOf(WHOLE);
  if (whole < 0 || said.lastIndexOf(kebab[corner]) > whole)
    return { [kebab[corner]]: written };
  const all = cornersOf(declared[whole].value);
  if (!all) return { [WHOLE]: written };
  all[corners.indexOf(corner)] = value;
  return { [WHOLE]: css(joinCorners(all)) };
}

/** Draws a change of a rule on the element, until the style sheet has it. */
export function showRadius(
  id: string,
  rule: ClassRule,
  values: Record<string, Value | undefined>,
) {
  const all = radiiIn(changedRule(rule, values)).map((r) => r ?? 0) as [
    Value,
    Value,
    Value,
    Value,
  ];
  const radius = joinCorners(all as Parameters<typeof joinCorners>[0]);
  previewStyle(id, { borderRadius: cssOf(radius, "radius") });
}
