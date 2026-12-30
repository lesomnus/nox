import type { WireLayer } from "../../../../tooling/catalog";
import { conditionsOf, isImpossible } from "../frame/conditions";
import type { Condition } from "../frame/protocol";
import { inWords, partsOf } from "./conditional";
import { borderSides } from "./shorthand";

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

type Width = Extract<Condition, { is: "width" }>;
const said: Readonly<Record<Width["than"], (px: string) => string>> = {
  ">=": (px) => `(min-width: ${px})`,
  ">": (px) => `(width > ${px})`,
  "<=": (px) => `(max-width: ${px})`,
  "<": (px) => `(width < ${px})`,
};
const otherSide = { ">=": "<", ">": "<=", "<=": ">", "<": ">=" } as const;
/** The same for two queries that ask for the same. */
export const keyOf = (query: string) =>
  isKnown(whenOf(query)) ? JSON.stringify(whenOf(query)) : query;
/** As many widths as a menu can offer, those next to the width of the frame. */
const MOST_WIDTHS = 4;
/**
 * The media queries that a value can go to: both sides of each width that the style sheet has a
 * query for, in its own words. Those that apply in the frame come first. If none of them is for a
 * page up to some width that the frame has, there is one of its own for that.
 */
export function queriesFor(rules: readonly Rule[], frame: number): string[] {
  const found = new Map<string, string>();
  const edges = new Set<number>();
  const note = (query: string) => {
    const key = keyOf(query);
    if (!found.has(key)) found.set(key, query);
  };
  const sides: Width[] = [];
  for (const { name, depth } of rules) {
    if (depth || !/^@media(?=\s|\()/i.test(name)) continue;
    const when = whenOf(name);
    const [only] = when;
    if (when.length !== 1 || only.is !== "width") continue;
    note(name);
    sides.push(only);
    edges.add(only.width);
  }
  const isNarrower = ({ width }: Width) => width < frame;
  const own = Math.ceil(frame / 10) * 10;
  if (sides.every(isNarrower)) {
    sides.push({ is: "width", than: "<=", width: own });
    edges.add(own);
  }
  for (const side of sides)
    for (const than of [side.than, otherSide[side.than]])
      note(`@media ${said[than](`${side.width}px`)}`);
  const near = [...edges]
    .sort((a, b) => Math.abs(a - frame) - Math.abs(b - frame))
    .slice(0, MOST_WIDTHS);
  return [...found.values()]
    .map((query) => ({ query, side: whenOf(query)[0] as Width }))
    .filter(({ side }) => near.includes(side.width))
    .sort(
      (a, b) =>
        Number(appliesAt([b.side], frame)) -
          Number(appliesAt([a.side], frame)) ||
        a.side.width - b.side.width ||
        (a.side.than < b.side.than ? -1 : a.side.than > b.side.than ? 1 : 0),
    )
    .map(({ query }) => query);
}

/** The styles that a declaration is about, such as the four sides for `padding`. */
export const partsIn = (name: string) =>
  name === "padding-inline"
    ? partsOf("paddingX")
    : name === "padding-block"
      ? partsOf("paddingY")
      : name === "border"
        ? borderSides.flatMap(partsOf)
        : partsOf(camel(name));
/**
 * The rule of the same style sheet that decides about a declaration in place of its own on a page
 * of some width. Only those for one of these classes, which count as much as each other.
 */
export function winnerOver<T extends WireLayer>(
  rules: readonly T[],
  classes: readonly string[],
  own: T,
  name: string,
  width: number,
): T | undefined {
  const parts = partsIn(name);
  const isImportant = (rule: T) =>
    rule.fields.some(
      (f) =>
        String(f.value).includes("!") &&
        parts.every((p) => partsIn(f.name).includes(p)),
    );
  const others = rules.filter((rule, i) => {
    if (rule === own || !rule.name.startsWith(".") || rule.depth > 1)
      return false;
    if (!classes.includes(rule.name.slice(1))) return false;
    const query = queryOf(rules, rule);
    const counts =
      !rule.depth || (query && appliesAt(whenOf(query), width) === true);
    const says = rule.fields.some((f) =>
      parts.every((p) => partsIn(f.name).includes(p)),
    );
    if (!counts || !says) return false;
    return isImportant(rule) || (i > rules.indexOf(own) && !isImportant(own));
  });
  return others.filter(isImportant).at(-1) ?? others.at(-1);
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
