import {
  htmlInfo,
  type PropField,
  type Value,
  type WireLayer,
  type WireModel,
  type WireProperty,
} from "../../../../tooling/catalog";
import { EditError } from "./error";
import {
  applyChanges,
  beforeOnLine,
  indentOf,
  newlineOf,
  startsLine,
  unitOf,
  type Change,
} from "./layout";
import { isSheet } from "./sheet-names";
import { problem } from "./value";

/*
 * Reads and edits CSS files, CSS Modules and plain ones alike. A rule is a layer and its
 * declarations are the fields, so that the commands `set` and `unset` and everything around them
 * work like in a screen. The Rust engine has the same in `sheet.rs`.
 */
export { isSheet };

type Declaration = {
  name: string;
  value: string;
  start: number;
  /** Where the value is. */
  from: number;
  to: number;
  /** After the semicolon, if there is one. */
  stop: number;
};
type Rule = {
  prelude: string;
  start: number;
  /** After the brace that opens it. */
  open: number;
  /** At the brace that closes it. */
  close: number;
  parent?: number;
  depth: number;
  /** Where the first rule inside starts. */
  inner?: number;
  declarations: Declaration[];
};

const isSpace = (c: string) => /^[ \t\r\n\f]$/.test(c);
/** After white space and comments, or -1 for a comment without an end. */
function skip(source: string, at: number): number {
  for (;;) {
    if (at < source.length && isSpace(source[at])) at++;
    else if (source.startsWith("/*", at)) {
      const end = source.indexOf("*/", at + 2);
      if (end < 0) return -1;
      at = end + 2;
    } else return at;
  }
}
/** Where a statement ends and where its first colon is, or undefined if something stays open. */
function statement(source: string, at: number) {
  const open: string[] = [];
  let colon = -1;
  for (; at < source.length; at++) {
    const c = source[at];
    if (c === "\\") at++;
    else if (c === '"' || c === "'") {
      for (at++; source[at] !== c; at++) {
        if (at >= source.length || source[at] === "\n") return;
        if (source[at] === "\\") at++;
      }
    } else if (source.startsWith("/*", at)) {
      const end = source.indexOf("*/", at + 2);
      if (end < 0) return;
      at = end + 1;
    } else if (c === "(") open.push(")");
    else if (c === "[") open.push("]");
    else if (c === ")" || c === "]") {
      if (open.pop() !== c) return;
    } else if (!open.length) {
      if (c === "{" || c === "}" || c === ";") break;
      if (c === ":" && colon < 0) colon = at;
    }
  }
  return open.length ? undefined : { at: Math.min(at, source.length), colon };
}
const trimEnd = (source: string, from: number, to: number) => {
  while (to > from && isSpace(source[to - 1])) to--;
  return to;
};

/**
 * The rules in the order they start, or undefined for a file with a syntax error. `fail` hears where
 * that is.
 */
function read(
  source: string,
  fail: (at: number) => void = () => {},
): Rule[] | undefined {
  const rules: Rule[] = [];
  const stack: number[] = [];
  let at = source.startsWith("\ufeff") ? 1 : 0;
  for (;;) {
    const before = at;
    at = skip(source, at);
    if (at < 0) return fail(source.indexOf("/*", before)) as undefined;
    if (at >= source.length) {
      if (!stack.length) return rules;
      return fail(rules[stack.at(-1)!].start) as undefined;
    }
    if (source[at] === ";") {
      at++;
      continue;
    }
    if (source[at] === "}") {
      const rule = stack.pop();
      if (rule === undefined) return fail(at) as undefined;
      rules[rule].close = at++;
      continue;
    }
    const start = at;
    const found = statement(source, start);
    if (!found) return fail(start) as undefined;
    const parent = stack.at(-1);
    const to = trimEnd(source, start, found.at);
    if (source[found.at] === "{") {
      if (parent !== undefined) rules[parent].inner ??= start;
      stack.push(rules.length);
      rules.push({
        prelude: source.slice(start, to).replace(/[ \t\r\n\f]+/g, " "),
        ...{ start, open: found.at + 1, close: 0, parent },
        depth: stack.length - 1,
        declarations: [],
      });
      at = found.at + 1;
      continue;
    }
    at = found.at;
    if (source[start] === "@") continue;
    if (parent === undefined || found.colon < 0)
      return fail(start) as undefined;
    const name = source.slice(start, trimEnd(source, start, found.colon));
    if (!/^[A-Za-z0-9_-]+$/.test(name)) return fail(start) as undefined;
    let from = found.colon + 1;
    while (from < to && isSpace(source[from])) from++;
    rules[parent].declarations.push({
      ...{ name, start, from, to: Math.max(from, to) },
      value: source.slice(from, to),
      stop: source[at] === ";" ? at + 1 : to,
    });
  }
}

/** What an editor can say about a style, which is the same as in the `style` of an element. */
function specOf(name: string): PropField | undefined {
  if (!/^[a-z]+(-[a-z]+)*$/.test(name)) return;
  const key = name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  const style = htmlInfo("div")?.props.style;
  const fields = style && "fields" in style ? style.fields : undefined;
  return fields && Object.hasOwn(fields, key)
    ? (fields as Record<string, PropField>)[key]
    : undefined;
}
const lineOf = (source: string, at: number) =>
  source.slice(0, at).split("\n").length;

const isClass = (prelude: string) =>
  /^\.-?[A-Za-z_][A-Za-z0-9_-]*$/.test(prelude);
/** Whether a rule is a media query that stands in no other rule. */
const isQuery = (rule: Rule) =>
  rule.parent === undefined && /^@media(?=\s|\(|$)/i.test(rule.prelude);
/**
 * Why a rule cannot be edited, because it counts for more than one class or only sometimes. One
 * that only a media query is around can be: its query says when it counts.
 */
function lockOf(source: string, rules: Rule[], rule: Rule) {
  if (rule.prelude.startsWith("@")) return "An at-rule";
  const aroundOf = ({ parent }: Rule) =>
    parent === undefined ? undefined : rules[parent];
  const query = aroundOf(rule);
  if (query && !isQuery(query)) return `Inside ${query.prelude}`;
  if (!isClass(rule.prelude)) {
    const at = rule.prelude.indexOf(":");
    const state = rule.prelude.slice(at);
    return at > 0 &&
      isClass(rule.prelude.slice(0, at)) &&
      /^[A-Za-z:-]+$/.test(state)
      ? `A rule for ${state}`
      : "Not a single class";
  }
  // The same query can be there more than once. Its last rule is the one that counts.
  const other = rules.find((r) => {
    const around = aroundOf(r);
    return (
      r !== rule &&
      r.prelude === rule.prelude &&
      (!around || isQuery(around)) &&
      around?.prelude === query?.prelude
    );
  });
  if (other)
    return `Another rule for ${rule.prelude} is on line ${lineOf(source, other.start)}`;
}
function declarationLock(source: string, rule: Rule, declaration: Declaration) {
  const { name, value } = declaration;
  if (!specOf(name)) return "Edit it in the source";
  if (value.includes("/*")) return "Has a comment";
  if (value.includes("!")) return "Marked as important";
  const other = rule.declarations.find(
    (d) => d !== declaration && d.name === name,
  );
  if (other) return `Also set on line ${lineOf(source, other.start)}`;
}

export function inspectSheet(
  source: string,
  file: string,
  revision: string,
): {
  wire: WireModel;
  broken: boolean;
  /** The line of the syntax error. */
  brokenLine?: number;
} {
  let brokenLine: number | undefined;
  const rules = read(source, (at) => void (brokenLine = lineOf(source, at)));
  const layers = (rules ?? []).map((rule, i): WireLayer => {
    const locked = lockOf(source, rules!, rule);
    return {
      id: `r${i}`,
      name: rule.prelude,
      line: lineOf(source, rule.start),
      start: rule.start,
      end: rule.close + 1,
      openingEnd: rule.inner ?? rule.close + 1,
      depth: rule.depth,
      container: false,
      ...(locked && { locked }),
      fields: rule.declarations.map((declaration): WireProperty => {
        const lock = declarationLock(source, rule, declaration);
        return {
          name: declaration.name,
          value: declaration.value,
          ...(lock && { locked: lock }),
          line: lineOf(source, declaration.start),
        };
      }),
    };
  });
  return {
    wire: { version: 2, revision, file, layers },
    broken: !rules,
    brokenLine,
  };
}

type SheetCommand = {
  type: string;
  id?: string;
  name?: string;
  value?: Value;
  path?: readonly unknown[];
  query?: string;
};

const refuse = () =>
  new EditError("invalid_value", "This value is not allowed for the property.");
/** What a file says for a value. A number has the unit that the property takes. */
function textOf(spec: PropField, value: Value | undefined) {
  const wrong = problem(spec, value as Value);
  if (wrong) throw new EditError(wrong.code, wrong.message);
  if (typeof value === "number") {
    const digits = String(value === 0 ? 0 : value).replace("e+", "e");
    return spec.unit === "px" && value !== 0 ? `${digits}px` : digits;
  }
  const text = String(value);
  if (
    !text ||
    isSpace(text[0]) ||
    isSpace(text.at(-1)!) ||
    text.includes("/*") ||
    // eslint-disable-next-line no-control-regex
    /[;{}<>\\!\u0000-\u001f\u007f\u2028\u2029]/.test(text)
  )
    throw refuse();
  return text;
}

/** Where a new declaration goes: after the others of the rule, laid out like them. */
function added(source: string, rule: Rule, text: string): Change[] {
  const newline = newlineOf(source);
  const last = rule.declarations.at(-1);
  if (!last) {
    const outer = indentOf(source, rule.start);
    const inner = `${newline}${outer}${unitOf(source)}${text};`;
    const { open: start, close } = rule;
    const empty = trimEnd(source, start, close) === start;
    return [
      empty
        ? { start, end: close, text: inner + newline + outer }
        : { start, end: start, text: inner },
    ];
  }
  const ended = source[last.stop - 1] === ";" && last.stop > last.to;
  if (!startsLine(source, last.start)) {
    const start = last.stop;
    return [{ start, end: start, text: `${ended ? "" : ";"} ${text};` }];
  }
  let start = last.stop;
  // A comment on the same line belongs to the declaration.
  const [comment] =
    /^[ \t]*\/\*(?:[^*\n]|\*(?!\/))*\*\/(?=[ \t]*\r?\n)/.exec(
      source.slice(start),
    ) ?? [];
  if (ended && comment) start += comment.length;
  const line = newline + indentOf(source, last.start) + text;
  return [{ start, end: start, text: `${ended ? "" : ";"}${line};` }];
}
/**
 * Without a declaration, and without its line if there is nothing else on it. A comment behind it
 * stays, in the place of the declaration.
 */
function removed(source: string, { start, stop }: Declaration): Change {
  const [rest] = /^[ \t]*(?:\r?\n|$)/.exec(source.slice(stop)) ?? [];
  if (startsLine(source, start) && rest !== undefined)
    return {
      start: start - beforeOnLine(source, start).length,
      end: stop + rest.length,
      text: "",
    };
  if (startsLine(source, start)) {
    while (/^[ \t]$/.test(source[stop] ?? "")) stop++;
    return { start, end: stop, text: "" };
  }
  while (/^[ \t]$/.test(source[start - 1] ?? "")) start--;
  return { start, end: stop, text: "" };
}

/** A query without what does not change it, to tell whether two are the same. */
const bare = (query: string) =>
  query.toLowerCase().replace(/[ \t\r\n\f]+/g, "");
/** The one width that a query is about, if it is about nothing else. */
function edgeOf(query: string) {
  const [, side, digits, unit] =
    /^\((min|max)-width:(\d+(?:\.\d+)?)(px|rem|em)\)$/.exec(bare(query)) ?? [];
  if (side) return { side, width: Number(digits) * (unit === "px" ? 1 : 16) };
  const [, than, edge, of] =
    /^\(width([<>])=?(\d+(?:\.\d+)?)(px|rem|em)\)$/.exec(bare(query)) ?? [];
  if (than)
    return {
      side: than === "<" ? "max" : "min",
      width: Number(edge) * (of === "px" ? 1 : 16),
    };
}
/** Whether a rule in `later` has to come after one in `query`, as it is for less of the widths. */
function isNarrower(later: string, query: string) {
  const [a, b] = [edgeOf(later), edgeOf(query)];
  if (!a || !b || a.side !== b.side) return false;
  return a.side === "max" ? a.width < b.width : a.width > b.width;
}
/** Whether a selector names a class, alone or with something else. */
function names(prelude: string, name: string) {
  for (let at = 0; (at = prelude.indexOf(name, at)) >= 0; at++)
    if (!/^[A-Za-z0-9_-]/.test(prelude.slice(at + name.length))) return true;
  return false;
}
/** In front of a rule and the comments right above it. */
function above(source: string, at: number) {
  for (;;) {
    const end = trimEnd(source, 0, at);
    const lines = source.slice(end, at).split("\n").length - 1;
    const open = source.lastIndexOf("/*", end);
    if (
      lines !== 1 ||
      !source.slice(0, end).endsWith("*/") ||
      !startsLine(source, open)
    )
      return at;
    at = open;
  }
}
/**
 * Where a new rule for a class goes, in a media query or in none: after those that it wins over and
 * before those that win over it. A query that is there already is used if it is in between.
 */
function newRule(
  source: string,
  rules: Rule[],
  name: string,
  query: string | undefined,
  text: string,
): Change {
  const newline = newlineOf(source);
  const unit = unitOf(source);
  const ruleIn = (indent: string) =>
    `${indent}${name} {${newline}` +
    `${text && `${indent}${unit}${text};${newline}`}${indent}}`;
  const atEnd = (said: string): Change => {
    const start = source.startsWith("\ufeff") ? 1 : 0;
    const to = trimEnd(source, start, source.length);
    const before = to > start ? newline + newline : "";
    return { start: to, end: source.length, text: before + said + newline };
  };
  const before = (rule: Rule, said: string): Change => {
    const start = above(source, rule.start);
    return { start, end: start, text: said + newline + newline };
  };
  const top = (rule: Rule): Rule =>
    rule.parent === undefined ? rule : top(rules[rule.parent]);
  const own = [
    ...new Set(rules.filter((r) => names(r.prelude, name)).map(top)),
  ];
  if (query === undefined)
    return own.length ? before(own[0], ruleIn("")) : atEnd(ruleIn(""));
  let next = own.length;
  while (
    next &&
    isQuery(own[next - 1]) &&
    isNarrower(own[next - 1].prelude.slice("@media".length), query)
  )
    next--;
  const [last, first] = [own[next - 1], own[next]] as (Rule | undefined)[];
  const block = rules
    .filter(
      (r) =>
        isQuery(r) &&
        bare(r.prelude.slice("@media".length)) === bare(query) &&
        (!last || r.start > last.start) &&
        (!first || r.start < first.start),
    )
    .at(-1);
  if (block) {
    const start = trimEnd(source, block.open, block.close);
    const outer = indentOf(source, block.start);
    const gap = start === block.open ? newline : newline + newline;
    return {
      ...{ start, end: block.close },
      text: gap + ruleIn(outer + unit) + newline + outer,
    };
  }
  const said = `@media ${query} {${newline}${ruleIn(unit)}${newline}}`;
  if (!last) return first ? before(first, said) : atEnd(said);
  let start = last.close + 1;
  const [comment] =
    /^[ \t]*\/\*(?:[^*\n]|\*(?!\/))*\*\/(?=[ \t]*\r?\n)/.exec(
      source.slice(start),
    ) ?? [];
  if (comment) start += comment.length;
  // Something can follow on the same line, or right on the next one.
  const [blanks] = /^[ \t]*/.exec(source.slice(start))!;
  const rest = source.slice(start + blanks.length);
  const end = rest && !/^\r?\n/.test(rest) ? start + blanks.length : start;
  const gap =
    end > start || (end === start && rest && !/^\r?\n/.test(rest))
      ? newline + newline
      : /^\r?\n[ \t]*[^ \t\r\n]/.test(rest)
        ? newline
        : "";
  return { start, end, text: newline + newline + said + gap };
}

/** Without a rule and the space in front of it, or behind the first one. */
function withoutRule(source: string, { start, close }: Rule): Change {
  const before = trimEnd(source, 0, start);
  let end = close + 1;
  if (before && source[before - 1] !== "{" && source[before - 1] !== "\ufeff")
    return { start: before, end, text: "" };
  while (end < source.length && isSpace(source[end])) end++;
  return { start: source[end] === "}" ? before : start, end, text: "" };
}

/**
 * Applies commands, or none of them. `rule` makes rules and `remove` takes them away, which is what
 * the others are called differently after.
 */
export function editSheet(source: string, commands: readonly SheetCommand[]) {
  let rules = read(source);
  if (!rules)
    throw new EditError(
      "syntax",
      "Fix the syntax errors in this file before editing.",
    );
  /** Where each rule is now, or -1 for one that is gone. */
  const places = rules.map((_, i) => i);
  for (const { type, id = "", name = "", value, path, query } of commands) {
    if (!["set", "unset", "rule", "remove"].includes(type))
      throw new EditError(
        "unsupported_command",
        "This command does not edit the source.",
      );
    let at = places.find((_, i) => id === `r${i}`) ?? -1;
    if (type === "rule") {
      if (
        !isClass(id) ||
        (query !== undefined &&
          (query.length > 200 || !/^[A-Za-z0-9 ().:<>=,%-]+$/.test(query)))
      )
        throw refuse();
      const same = rules.flatMap((r, i) => {
        const around = r.parent === undefined ? undefined : rules![r.parent];
        const fits =
          r.prelude === id &&
          (query === undefined
            ? !around
            : around &&
              isQuery(around) &&
              bare(around.prelude.slice("@media".length)) === bare(query));
        return fits ? [i] : [];
      });
      const spec = name ? specOf(name) : undefined;
      if (name && !spec)
        throw new EditError(
          "unknown_property",
          "This property cannot be changed.",
        );
      if (!same.length) {
        const text = spec ? `${name}: ${textOf(spec, value)}` : "";
        const change = newRule(source, rules, id, query, text);
        const next = applyChanges(source, [change]).source;
        const after = read(next);
        const before = rules.filter((r) => r.start < change.start).length;
        const more = (after?.length ?? 0) - rules.length;
        const made = after?.[before + more - 1];
        const around =
          made?.parent === undefined ? undefined : after![made.parent];
        const said = made?.declarations.map((d) => `${d.name}: ${d.value}`);
        // Whatever the query contains, it must be nothing else than that.
        if (
          (more !== 1 && !(more === 2 && query !== undefined)) ||
          made?.prelude !== id ||
          said!.join() !== text ||
          (query === undefined
            ? !!around
            : !around ||
              !isQuery(around) ||
              bare(around.prelude) !== bare(`@media ${query}`))
        )
          throw refuse();
        places.forEach((p, i) => p >= before && (places[i] = p + more));
        source = next;
        rules = after!;
        continue;
      }
      if (!name) continue;
      at = same[0];
    }
    if (at < 0)
      throw new EditError("unknown_node", "This component no longer exists.");
    const rule: Rule = rules[at];
    if (type === "remove") {
      if (lockOf(source, rules, rule) || rule.inner !== undefined)
        throw new EditError(
          "locked_property",
          "This property cannot be changed.",
        );
      let gone = [at];
      let next = applyChanges(source, [withoutRule(source, rule)]).source;
      let after = read(next);
      // A query without a rule says nothing. One with a comment stays.
      const around = rule.parent === undefined ? undefined : after?.[at - 1];
      if (
        around &&
        rule.parent === at - 1 &&
        trimEnd(next, around.open, around.close) === around.open
      ) {
        next = applyChanges(next, [withoutRule(next, around)]).source;
        after = read(next);
        gone = [at - 1, at];
      }
      if (after?.length !== rules.length - gone.length) throw refuse();
      places.forEach((p, i) => {
        if (gone.includes(p)) places[i] = -1;
        else if (p > at) places[i] = p - gone.length;
      });
      source = next;
      rules = after;
      continue;
    }
    if (path?.length)
      throw new EditError(
        "invalid_path",
        "This part of the value does not exist.",
      );
    const old = rule.declarations.find((d) => d.name === name);
    if (
      lockOf(source, rules, rule) ||
      (old && declarationLock(source, rule, old))
    )
      throw new EditError(
        "locked_property",
        "This property cannot be changed.",
      );
    const spec = specOf(name);
    if (!spec)
      throw new EditError(
        "unknown_property",
        "This property cannot be changed.",
      );
    if (type === "unset" && !old) continue;
    const text = type === "unset" ? undefined : textOf(spec, value);
    const next = applyChanges(
      source,
      text === undefined
        ? [removed(source, old!)]
        : old
          ? [{ start: old.from, end: old.to, text }]
          : added(source, rule, `${name}: ${text}`),
    ).source;
    const after = read(next);
    // Whatever a value contains, it must not reach beyond its declaration.
    const now = after?.[at]?.declarations;
    const count = rule.declarations.length;
    const wanted = text === undefined ? count - 1 : old ? count : count + 1;
    if (
      after?.length !== rules.length ||
      now?.length !== wanted ||
      now.find((d) => d.name === name)?.value !== text
    )
      throw refuse();
    source = next;
    rules = after;
  }
  const nodes = places.map((to, i) => ({
    from: `r${i}`,
    to: to < 0 ? null : `r${to}`,
  }));
  return { source, nodes };
}
