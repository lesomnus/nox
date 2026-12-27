import { inspectSheet } from "../source/sheet";

/** One rule of a style sheet that a draft is different in. */
export type RuleChange = {
  path: string;
  /** What it is for, such as `.item:hover` or `.item at @media (width < 600px)`. */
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
type Rule = Omit<RuleChange, "says"> & { said: Map<string, string> };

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

function rulesOf(source: string, path: string) {
  const { wire, broken } = inspectSheet(source, path, "");
  if (broken) return;
  const found = new Map<string, Rule>();
  const open: { name: string; classes: string[] }[] = [];
  for (const { name, depth, line, fields } of wire.layers) {
    open.length = depth;
    const isAt = name.startsWith("@");
    const outer = open.at(-1)?.classes ?? [];
    const classes = isAt ? outer : classesOf(name, outer);
    open.push({ name, classes });
    const names = open.map((o) => o.name);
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
    found.set(key, {
      ...{ path, classes, line, key },
      selector:
        plain.length && at.length ? `${selector} at ${at.join(" ")}` : selector,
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
    .map(([key, { said: _, ...rule }]) => {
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
      return { ...rule, says };
    })
    .filter(({ says }) => says.length);
}
const cut = (all: readonly string[], count: number) =>
  all.length > count + 1
    ? [...all.slice(0, count), `${all.length - count} more`]
    : all;
/** One change in words, such as `.item gap 16px → 24px`. */
export const ruleWords = ({ selector, says }: RuleChange) =>
  `${selector} ${cut(says, 3).join(", ")}`;
