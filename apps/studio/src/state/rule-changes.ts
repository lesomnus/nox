import { inspectSheet } from "../source/sheet";
import { queryWords } from "./queries";

/** One rule of a style sheet that a draft is different in. */
export type RuleChange = {
  path: string;
  kind: "added" | "changed" | "removed";
  /** What it is for, such as `.item:hover` or `.item below 600px`. */
  selector: string;
  /** The classes of the elements that it applies to, as far as it names some. */
  classes: string[];
  /** What is different, such as `gap 16px → 24px`. */
  says: string[];
  /** The line of the rule now, or of the one that is gone. */
  line: number;
  /** Tells it apart from others for the same elements. */
  key: string;
};
type Rule = Omit<RuleChange, "says" | "kind"> & {
  said: Map<string, string>;
  start: number;
  end: number;
  /** Where the first rule inside starts, or the end without one. */
  head: number;
  /** The key of the rule around it. */
  parent?: string;
};

const named = (selector: string) =>
  [...selector.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map(([, name]) => name);
/** Parts of a selector, without the commas and spaces that are in brackets. */
const partsOf = (selector: string, between: RegExp) =>
  selector.replace(/\([^()]*\)|\[[^\]]*\]/g, "").split(between);
/** The classes of the elements themselves, or else of those around them. */
function classesOf(selector: string, outer: string[]) {
  const all = partsOf(selector, /,/).flatMap((one) => {
    const compounds = partsOf(one.trim(), /[\s>+~]+/).filter(Boolean);
    const own = named(compounds.at(-1) ?? "");
    if (own.length) return own;
    const around = compounds.flatMap(named).slice(-1);
    return around.length ? around : one.includes("&") ? outer : [];
  });
  return [...new Set(all)];
}

/** Where a rule counts, such as `up to 600px`. What is not a media query stays as code. */
const whereOf = (rule: string) =>
  /^@media(?=\s|\()/i.test(rule) ? queryWords(rule) : `in ${rule}`;

function rulesOf(source: string, path: string) {
  const { wire, broken } = inspectSheet(source, path, "");
  if (broken) return;
  const found = new Map<string, Rule>();
  const open: { name: string; classes: string[]; key: string }[] = [];
  for (const layer of wire.layers) {
    const { name, depth, line, fields, start, end } = layer;
    open.length = depth;
    const isAt = name.startsWith("@");
    const outer = open.at(-1)?.classes ?? [];
    const classes = isAt ? outer : classesOf(name, outer);
    const parent = open.at(-1)?.key;
    const names = [...open.map((o) => o.name), name];
    const plain = names.filter((n) => !n.startsWith("@"));
    const at = names.filter((n) => n.startsWith("@"));
    const selector =
      plain
        .reduce(
          (all, n) =>
            n.includes("&") ? n.replaceAll("&", all) : `${all} ${n}`,
          "",
        )
        .trim() || name;
    let key = names.join(" { ");
    // The same selector can be there more than once.
    while (found.has(key)) key += "'";
    open.push({ name, classes, key });
    found.set(key, {
      ...{ path, classes, line, key, parent },
      ...{ start, end, head: layer.openingEnd },
      selector:
        plain.length && at.length
          ? `${selector} ${at.map(whereOf).join(" ")}`
          : selector,
      said: new Map(fields.map((f) => [f.name, String(f.value)])),
    });
  }
  return found;
}

/** The rules that two versions of a style sheet say something else in. */
export function ruleChanges(
  before: string,
  after: string,
  path: string,
): RuleChange[] {
  const [old, now] = [rulesOf(before, path), rulesOf(after, path)];
  if (!old || !now) return [];
  return [...new Map([...now, ...[...old].filter(([key]) => !now.has(key))])]
    .map(([key, { path, selector, classes, line }]): RuleChange => {
      const was = old.get(key)?.said ?? new Map<string, string>();
      const is = now.get(key)?.said ?? new Map<string, string>();
      const says = [...new Set([...was.keys(), ...is.keys()])].flatMap(
        (name) => {
          const [a, b] = [was.get(name), is.get(name)];
          if (a === b) return [];
          if (a === undefined) return `new ${name} ${b}`;
          return b === undefined
            ? `no ${name} any more`
            : `${name} ${a} → ${b}`;
        },
      );
      const kind = !old.has(key)
        ? "added"
        : now.has(key)
          ? "changed"
          : "removed";
      return { ...{ path, kind, selector, classes, line, key }, says };
    })
    .filter(({ says }) => says.length);
}

/** A piece of code without its lines, if nothing else is on them, and one blank line less. */
function without(source: string, start: number, end: number) {
  const before = source.slice(0, start).replace(/[ \t]*$/, "");
  const after = source.slice(end);
  if (!/(^|\n)$/.test(before) || !/^[ \t]*(\r?\n|$)/.test(after))
    return source.slice(0, start) + after;
  const rest = after.replace(/^[ \t]*(\r?\n|$)/, "");
  return /(^|\n)\r?\n$/.test(before) && /^(\s*(\}|$)|\r?\n)/.test(rest)
    ? before.replace(/\r?\n$/, "") + rest
    : before + rest;
}
/** The text of a rule from before, with the rules inside that are there now. */
function oldText(before: string, now: string, was: Rule, is: Rule) {
  const text = before.slice(was.start, was.end);
  if (was.head === was.end && is.head === is.end) return text;
  // What is inside of it are changes of their own.
  return before.slice(was.start, was.head) + now.slice(is.head, is.end);
}
/** Puts a rule back next to the one that it stood after or before, or into the one around it. */
function putBack(
  before: string,
  now: string,
  rule: Rule,
  old: Map<string, Rule>,
  left: Map<string, Rule>,
) {
  const all = [...old.values()].filter((r) => r.parent === rule.parent);
  const at = all.indexOf(rule);
  const lineStart = before.lastIndexOf("\n", rule.start - 1) + 1;
  const indent = /^[ \t]*/.exec(before.slice(lineStart, rule.start))![0];
  const text = before.slice(rule.start, rule.end);
  const newline = before.includes("\r\n") ? "\r\n" : "\n";
  const isKept = (r: Rule) => left.has(r.key);
  const previous = all.slice(0, at).filter(isKept).at(-1);
  const next = all.slice(at + 1).find(isKept);
  /** As much room as there is before a rule, without the comments. */
  const roomOf = (r: Rule) => {
    const [space] = /\s*$/.exec(before.slice(0, r.start))!;
    return newline.repeat(Math.min(2, space.split("\n").length - 1)) || " ";
  };
  if (previous) {
    const { end } = left.get(previous.key)!;
    const room = roomOf(rule);
    const lead = room === " " ? room : room + indent;
    return now.slice(0, end) + lead + text + now.slice(end);
  }
  if (next) {
    const { start } = left.get(next.key)!;
    const room = roomOf(all[at + 1]);
    const tail = room === " " ? room : room + indent;
    return now.slice(0, start) + text + tail + now.slice(start);
  }
  if (rule.parent === undefined)
    return (
      now.replace(/\s*$/, now.trim() ? newline.repeat(2) : "") + text + newline
    );
  const around = left.get(rule.parent);
  if (!around) return undefined;
  const close = around.end - 1;
  const inside = now.slice(0, close).replace(/\s*$/, "");
  const outer = indent.replace(/(\t| {1,2})$/, "");
  const room = inside.endsWith("{") ? newline : roomOf(rule);
  return inside + room + indent + text + newline + outer + now.slice(close);
}
/**
 * A style sheet with one rule as it was before, while the others stay as they are now. It is
 * undefined if that would be more than this rule.
 */
export function withOldRule(before: string, now: string, key: string) {
  const [old, left] = [rulesOf(before, ""), rulesOf(now, "")];
  if (!old || !left) return undefined;
  const [was, is] = [old.get(key), left.get(key)];
  const next =
    is && was
      ? now.slice(0, is.start) +
        oldText(before, now, was, is) +
        now.slice(is.end)
      : is
        ? without(now, is.start, is.end)
        : was && putBack(before, now, was, old, left);
  if (next === undefined) return undefined;
  const keysOf = (source: string) =>
    ruleChanges(before, source, "").map((c) => `${c.key} ${c.says.join()}`);
  const rest = keysOf(next);
  const known = keysOf(now);
  if (ruleChanges(before, next, "").some((c) => c.key === key))
    return undefined;
  return rest.every((c) => known.includes(c)) ? next : undefined;
}

const cut = (all: readonly string[], count: number) =>
  all.length > count + 1
    ? [...all.slice(0, count), `${all.length - count} more`]
    : all;
/** One change in words, such as `.item gap 16px → 24px`. */
export const ruleWords = ({ kind, selector, says }: RuleChange) =>
  kind === "removed"
    ? `${selector} is gone`
    : `${selector} ${cut(says, 3).join(", ")}`;
/** What it does to take one back. */
export const whatRuleTakes = ({ kind }: RuleChange) =>
  kind === "added"
    ? "Removes the rule with all that is inside."
    : kind === "removed"
      ? "Puts the rule back where it was."
      : "Resets all that this draft changed in this rule.";
