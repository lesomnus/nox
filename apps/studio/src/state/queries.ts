import type { WireLayer } from "../../../../tooling/catalog";
import { conditionsOf, isImpossible } from "../frame/conditions";
import type { Condition } from "../frame/protocol";
import { inWords, partsOf } from "./conditional";

/*
 * The rules of a style sheet that stand in a media query. Those for a single class can be changed
 * like the one for every width, but the frame only shows them while it is as wide as they ask for.
 */

type Rule = Pick<WireLayer, "name" | "depth" | "locked">;

/** The media query around a rule, such as `@media (min-width: 768px)`, if no other rule is around it. */
export function queryOf<T extends Rule>(rules: readonly T[], rule: T) {
  if (!rule.depth) return;
  const at = rules.indexOf(rule);
  const { name } = rules
    .slice(0, at)
    .reverse()
    .find((r) => !r.depth)!;
  return /^@media(?=\s|\()/i.test(name) ? name : undefined;
}
/** The one rule of a class that can be changed, for every width or in a query. */
export const ruleFor = <T extends Rule>(
  rules: readonly T[],
  className: string,
  query?: string,
) =>
  rules.find(
    (r) =>
      !r.locked && r.name === `.${className}` && queryOf(rules, r) === query,
  );

export const whenOf = (query: string) =>
  conditionsOf(query.replace(/^@media/i, ""));
/** Whether Studio has words for all that a query asks for. */
const isKnown = (when: readonly Condition[]) =>
  when.length > 0 && when.every((c) => c.is !== "query");
/** Such as `from 768px up`, to tell a rule from others for the same class. */
export function queryWords(query: string) {
  const when = whenOf(query);
  return isKnown(when) ? inWords(when) : `in ${query}`;
}
/** The same above the rules, with the code where there are no words for it. */
export function queryHeading(query: string) {
  const when = whenOf(query);
  const words = isKnown(when)
    ? inWords(when)
    : inWords([{ is: "query", text: "" }]);
  return {
    words: words[0].toUpperCase() + words.slice(1),
    code: isKnown(when) ? undefined : query,
  };
}

const widthsIn = (when: readonly Condition[]) =>
  when.filter((c) => c.is === "width");
/** Whether a query holds in a frame. Undefined if that is not only a question of its width. */
export function appliesAt(when: readonly Condition[], width: number) {
  const widths = widthsIn(when);
  const holds = widths.every(({ than, width: edge }) =>
    than === ">="
      ? width >= edge
      : than === ">"
        ? width > edge
        : than === "<="
          ? width <= edge
          : width < edge,
  );
  return !holds ? false : widths.length === when.length ? true : undefined;
}

/** The widths that a frame can have. */
export const frameWidths = { min: 160, max: 2560 };
/** A width close to that of the frame where the rules count, a round one if there is one. */
export function widthFor(when: readonly Condition[], now: number) {
  if (isImpossible(when)) return;
  let [least, most] = [frameWidths.min, frameWidths.max];
  for (const { than, width } of widthsIn(when))
    if (than === ">=") least = Math.max(least, Math.ceil(width));
    else if (than === ">") least = Math.max(least, Math.floor(width) + 1);
    else if (than === "<=") most = Math.min(most, Math.floor(width));
    else most = Math.min(most, Math.ceil(width) - 1);
  if (least > most) return;
  if (now < least) {
    const round = Math.ceil(least / 100) * 100;
    return round <= most ? round : least;
  }
  const round = Math.floor(most / 100) * 100;
  return now <= most ? now : round >= least ? round : most;
}

const camel = (name: string) =>
  name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
/** Which of some declarations is about these styles, such as `padding` about `paddingTop`. */
export function declarationFor(
  names: readonly string[],
  styles: readonly string[],
) {
  const exact = names.find((name) =>
    partsOf(camel(name)).some((part) => styles.includes(part)),
  );
  // Such as `padding-inline`.
  const word = (name: string) => /^[a-z]+/.exec(name)?.[0];
  return (
    exact ?? names.find((name) => styles.some((s) => word(s) === word(name)))
  );
}
