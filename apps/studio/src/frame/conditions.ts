import type { Condition } from "./protocol";

/** Reads when a rule applies, from the texts of its selector and of the queries around it. */

/** The parts of a list, without looking into brackets. */
export function splitList(text: string, by = /,/): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (!depth) {
      const [found] = by.exec(text.slice(i, i + 5)) ?? [];
      if (found === undefined || !text.startsWith(found, i)) continue;
      parts.push(text.slice(from, i).trim());
      i += found.length - 1;
      from = i + 1;
    }
  }
  return [...parts, text.slice(from).trim()].filter(Boolean);
}

const pixels = (text: string) => {
  const [, digits, unit] = /^([\d.]+)(px|rem|em)$/.exec(text.trim()) ?? [];
  if (digits === undefined) return;
  // In a query, both are about the size that the browser begins with.
  return Number((Number(digits) * (unit === "px" ? 1 : 16)).toFixed(2));
};
const turned = { "<": ">", "<=": ">=", ">": "<", ">=": "<=" } as const;
type Than = keyof typeof turned;

/** The conditions of one feature, such as `(width >= 48rem)`, or undefined if it is another one. */
function featureOf(text: string, of?: "container"): Condition[] | undefined {
  const own = of && { of };
  const [, end, length] =
    /^\((min|max)-(?:width|inline-size)\s*:\s*([^)]+)\)$/.exec(text) ?? [];
  if (end) {
    const width = pixels(length);
    if (width === undefined) return;
    return [{ is: "width", than: end === "min" ? ">=" : "<=", width, ...own }];
  }
  const range =
    /^\((?:([\d.]+\w+)\s*(<=?|>=?)\s*)?(?:width|inline-size)(?:\s*(<=?|>=?)\s*([\d.]+\w+))?\)$/.exec(
      text,
    );
  if (range) {
    const [, low, first, second, high] = range;
    const found: Condition[] = [];
    for (const [given, than] of [
      [low, first && turned[first as Than]],
      [high, second as Than | undefined],
    ] as const) {
      if (!given || !than) continue;
      const width = pixels(given);
      if (width === undefined) return;
      found.push({ is: "width", than, width, ...own });
    }
    if (found.length) return found;
  }
  const [, theme] =
    /^\(prefers-color-scheme:\s*(dark|light)\)$/.exec(text) ?? [];
  if (theme) return [{ is: "theme", name: theme as "dark" | "light" }];
  // Whether there is a pointer at all is no news next to the state itself.
  if (/^\((?:any-)?(?:hover|pointer):\s*(?:hover|fine)\)$/.test(text))
    return [];
  if (/^(?:only\s+)?(?:screen|all)$/.test(text)) return [];
  if (text === "print") return [{ is: "print" }];
}
/** Whether no page could match a query. A style sheet that is turned off can have such a one. */
export const isNever = (query: string) => {
  const all = splitList(query);
  return all.length > 0 && all.every((one) => /^not\s+all$/i.test(one));
};
/** Whether no page is as wide as all of these ask for. */
export const isImpossible = (when: readonly Condition[]) => {
  const page = when.filter((c) => c.is === "width" && !c.of) as Extract<
    Condition,
    { is: "width" }
  >[];
  const [least, most] = [">", "<"].map((way) =>
    page.filter((c) => c.than.startsWith(way)),
  );
  return least.some((a) =>
    most.some(
      (b) =>
        a.width > b.width ||
        (a.width === b.width && !(a.than === ">=" && b.than === "<=")),
    ),
  );
};
/**
 * When a query applies. One that this does not understand is there with its text, which only tells
 * it from others.
 */
export function conditionsOf(query: string, of?: "container"): Condition[] {
  const text = query.trim().toLowerCase();
  const all = splitList(text, /^\sand\s/).map((part) => featureOf(part, of));
  return splitList(text).length === 1 && all.every((c) => c !== undefined)
    ? all.flat()
    : [{ is: "query", text: query.trim().slice(0, 120), ...(of && { of }) }];
}

const states: Readonly<Record<string, string>> = {
  hover: "hover",
  ...{ focus: "focus", "focus-visible": "focus", "focus-within": "focus" },
  active: "active",
  ...Object.fromEntries(
    ["disabled", "enabled", "checked", "indeterminate", "invalid", "valid"]
      .concat("required", "optional", "read-only", "placeholder-shown")
      .concat("visited", "target", "open", "user-invalid", "autofill")
      .map((name) => [name, name]),
  ),
};
const STATE = new RegExp(
  `(?<!\\\\|:):(${Object.keys(states)
    .sort((a, b) => b.length - a.length)
    .join("|")})(?![\\w(-])`,
  "g",
);
const THEME =
  /(?<=^|[\s(,]|html|:root)\.(dark|light)(?![\w\\-])|\[data-(?:[\w-]+-)?(?:theme|mode|color-scheme)\s*=\s*["']?(dark|light)["']?\]/g;
/** Holds for every element, wherever a selector had something else. */
const ANY = ":where(*)";
/** The selector without the states and the theme that it asks for, and what those are. */
export function withoutStates(selector: string) {
  const when: Condition[] = [];
  const note = (condition: Condition) => {
    const text = JSON.stringify(condition);
    if (!when.some((c) => JSON.stringify(c) === text)) when.push(condition);
    return ANY;
  };
  const test = selector
    .replace(/(?<!\\):not\(\s*:([\w-]+)\s*\)/g, (all, name: string) =>
      Object.hasOwn(states, name)
        ? note({ is: "state", name: states[name], not: true })
        : all,
    )
    .replace(STATE, (_, name: string) =>
      note({ is: "state", name: states[name] }),
    )
    .replace(THEME, (_, a?: string, b?: string) =>
      note({ is: "theme", name: (a ?? b) as "dark" | "light" }),
    );
  return { test, when };
}
