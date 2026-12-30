import type { Condition, Conditional, Deciding } from "./protocol";
import {
  conditionsOf,
  isImpossible,
  isNever,
  splitList,
  withoutStates,
} from "./conditions";

/*
 * The rules of the page that give an element a style only at some widths, on hover and so on. The
 * browser tells how an element looks now, and not that it looks otherwise elsewhere.
 */

const sides = ["top", "right", "bottom", "left"];
const corners = ["top-left", "top-right", "bottom-right", "bottom-left"];
/** Shorthands that a value can be in, the closest one last. */
const inside: Readonly<Record<string, readonly string[]>> = {
  ...Object.fromEntries(
    ["padding", "margin"].flatMap((name) =>
      sides.map((side) => [
        `${name}-${side}`,
        [
          name,
          `${name}-${side === "top" || side === "bottom" ? "block" : "inline"}`,
        ],
      ]),
    ),
  ),
  ...Object.fromEntries(
    corners.map((corner) => [`border-${corner}-radius`, ["border-radius"]]),
  ),
  ...Object.fromEntries(
    sides.flatMap((side) =>
      ["width", "style", "color"].map((part) => [
        `border-${side}-${part}`,
        ["border", `border-${part}`, `border-${side}`],
      ]),
    ),
  ),
  "background-color": ["background"],
  "row-gap": ["gap"],
  "column-gap": ["gap"],
  "font-size": ["font"],
  "font-weight": ["font"],
  "line-height": ["font"],
  "flex-grow": ["flex"],
  "flex-shrink": ["flex"],
  "flex-direction": ["flex-flow"],
  "flex-wrap": ["flex-flow"],
  "overflow-x": ["overflow"],
  ...Object.fromEntries(sides.map((side) => [side, ["inset"]])),
};
/** What Studio has fields for. */
const wanted: ReadonlySet<string> = new Set([
  ...Object.keys(inside),
  ...["width", "height", "min-width", "max-width", "min-height", "max-height"],
  ...["color", "opacity", "box-shadow", "text-align", "letter-spacing"],
  ...["align-items", "justify-content", "display", "position", "z-index"],
  ...["grid-template-columns", "justify-items", "align-self", "justify-self"],
  ...["border-collapse"],
]);
const logical: Readonly<Record<string, string>> = {
  "inline-start": "left",
  "inline-end": "right",
  "block-start": "top",
  "block-end": "bottom",
};
const physical = (name: string) =>
  name.replace(
    /^(padding|margin|inset)-((?:inline|block)-(?:start|end))$/,
    (_, own: string, side: string) =>
      own === "inset" ? logical[side] : `${own}-${logical[side]}`,
  );
const camel = (name: string) =>
  name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

type Said = { by: string; text: string; important: boolean };
type Rule = {
  /** The selector as it would be in every state. */
  test: string;
  selector: string;
  when: Condition[];
  /** The media queries that it is in. */
  media: string[];
  /** Whether something tells if it applies now. */
  sure: boolean;
  said: Map<string, Said>;
  /** The class of the element that it is about. */
  className?: string;
  sheet?: string;
  layer: number;
  weight: number;
  order: number;
};

function declared(style: CSSStyleDeclaration) {
  const said = new Map<string, Said>();
  for (const own of style) {
    const name = physical(own);
    if (!wanted.has(name)) continue;
    // A shorthand with a variable is the only place that has the text.
    const by = [own, ...[...(inside[name] ?? [])].reverse()].find((n) =>
      style.getPropertyValue(n),
    );
    if (!by) continue;
    said.set(name, {
      by: by === own ? name : by,
      text: style.getPropertyValue(by).trim(),
      important: style.getPropertyPriority(own) === "important",
    });
  }
  return said;
}

/** Enough to tell which of two rules wins. */
function weightOf(selector: string) {
  const text = selector
    .replace(/:where\((?:[^()]|\([^()]*\))*\)/g, "")
    .replace(/\\./g, "x")
    .replace(/:(?:is|not|has)(?=\()/g, "");
  const count = (pattern: RegExp) => text.match(pattern)?.length ?? 0;
  return (
    count(/#[\w-]+/g) * 10_000 +
    count(/\.[\w-]+|\[[^\]]*\]|(?<!:):[\w-]+/g) * 100 +
    count(/(?:^|[\s>+~(])[a-z][\w-]*/gi)
  );
}
const CLASS = /^\.((?:\\.|[\w-]|[^\0-\x7f])+)/;
/** The class that every element of a selector has, if one can be told. */
function classOf(selector: string) {
  let depth = 0;
  let from = 0;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i];
    if (c === "\\") i++;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (!depth && /[\s>+~]/.test(c)) from = i + 1;
  }
  let last = selector.slice(from);
  // A rule inside of another one is about the elements of that.
  const [, only] = /^:is\((\.(?:\\.|[\w-]|[^\0-\x7f])+)\)/.exec(last) ?? [];
  if (only) last = only;
  const name = CLASS.exec(last.replace(/^[a-z][\w-]*/i, ""))?.[1];
  return name?.replace(/\\([\da-f]{1,6}\s?|.)/gi, (_, c: string) =>
    c.length > 1 || /[\da-f]/i.test(c)
      ? String.fromCodePoint(parseInt(c, 16) || 0xfffd)
      : c,
  );
}

type Index = { classes: Map<string, Rule[]>; others: Rule[]; any: boolean };
let index: Index | undefined;
/** What the values are in the theme of now. */
const shown = new Map<string, string>();
export const forgetValues = () => shown.clear();
/** The style sheets of the page are others now. */
export function forgetRules() {
  index = undefined;
  forgetValues();
}

function readRules(): Index {
  const found: Index = { classes: new Map(), others: [], any: false };
  const layers: string[] = [];
  const rankOf = (name: string) => {
    if (!layers.includes(name)) layers.push(name);
    return layers.indexOf(name);
  };
  let order = 0;
  type Around = {
    parents?: string[];
    media: string[];
    when: Condition[];
    sure: boolean;
    layer?: string;
    sheet?: string;
  };
  const add = (style: CSSStyleDeclaration, around: Around) => {
    const said = declared(style);
    order++;
    if (!said.size) return;
    for (const selector of around.parents ?? []) {
      // They are about a part of the element, and not about itself.
      if (
        /::|(?<!\\):(?:before|after|first-line|first-letter)\b/.test(selector)
      )
        continue;
      const { test, when } = withoutStates(selector);
      const rule: Rule = {
        ...{ test, selector, said, order, media: around.media },
        ...{ sure: around.sure, sheet: around.sheet },
        when: [...around.when, ...when],
        className: classOf(selector),
        layer: around.layer === undefined ? Infinity : rankOf(around.layer),
        weight: weightOf(selector),
      };
      if (isImpossible(rule.when)) continue;
      found.any ||= rule.when.length > 0;
      if (rule.className === undefined) found.others.push(rule);
      else {
        const all = found.classes.get(rule.className);
        if (all) all.push(rule);
        else found.classes.set(rule.className, [rule]);
      }
    }
  };
  const read = (rules: CSSRuleList, around: Around) => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule) {
        const { parents } = around;
        const own = splitList(rule.selectorText).flatMap((one) =>
          !parents
            ? [one]
            : parents.map((parent) =>
                /(?<!\\)&/.test(one)
                  ? one.replace(/(?<!\\)&/g, () => `:is(${parent})`)
                  : `:is(${parent}) ${one}`,
              ),
        );
        const next = { ...around, parents: own };
        add(rule.style, next);
        if (rule.cssRules?.length) read(rule.cssRules, next);
      } else if (rule instanceof CSSMediaRule) {
        const text = rule.media.mediaText;
        if (isNever(text)) continue;
        read(rule.cssRules, {
          ...around,
          media: [...around.media, text],
          when: [...around.when, ...conditionsOf(text)],
        });
      } else if (
        typeof CSSContainerRule !== "undefined" &&
        rule instanceof CSSContainerRule
      )
        read(rule.cssRules, {
          ...around,
          sure: false,
          when: [
            ...around.when,
            ...conditionsOf(rule.containerQuery, "container"),
          ],
        });
      else if (rule instanceof CSSLayerStatementRule)
        for (const name of rule.nameList)
          rankOf(around.layer === undefined ? name : `${around.layer}.${name}`);
      else if (rule instanceof CSSLayerBlockRule) {
        const name = rule.name || `(${order})`;
        const layer =
          around.layer === undefined ? name : `${around.layer}.${name}`;
        rankOf(layer);
        read(rule.cssRules, { ...around, layer });
      } else if (rule instanceof CSSSupportsRule) {
        if (CSS.supports(rule.conditionText)) read(rule.cssRules, around);
      } else if (rule instanceof CSSImportRule) {
        if (rule.styleSheet) enter(rule.styleSheet, around, rule);
      }
      // Declarations that come after a rule inside of the same one.
      else if ("style" in rule && around.parents)
        add(rule.style as CSSStyleDeclaration, around);
    }
  };
  const enter = (sheet: CSSStyleSheet, around: Around, by?: CSSImportRule) => {
    const text = (by ?? sheet).media.mediaText;
    // One that only another screen needs is turned off with its query. See `sheets.ts`.
    if (sheet.disabled || isNever(text)) return;
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      // It comes from another site.
      return;
    }
    const layer = by?.layerName ?? undefined;
    read(rules, {
      ...around,
      ...(text && {
        media: [...around.media, text],
        when: [...around.when, ...conditionsOf(text)],
      }),
      ...(layer !== undefined && { layer: layer || `(${order})` }),
    });
  };
  for (const sheet of [
    ...document.styleSheets,
    ...document.adoptedStyleSheets,
  ]) {
    const owner = sheet.ownerNode;
    // What Studio draws is no rule of the app.
    if (owner instanceof HTMLElement && "noxOverlay" in owner.dataset) continue;
    const file =
      owner instanceof HTMLElement ? owner.dataset.viteDevId : undefined;
    enter(sheet, { media: [], when: [], sure: true, sheet: file });
  }
  return found;
}

const matches = (node: Element, selector: string) => {
  try {
    return node.matches(selector);
  } catch {
    return false;
  }
};
/** Whether the first of two declarations counts, when both rules apply. */
const beats = (a: Rule, b: Rule, name: string) => {
  const [x, y] = [a.said.get(name)!.important, b.said.get(name)!.important];
  if (x !== y) return x;
  // The layers of what is important count the other way around.
  if (a.layer !== b.layer) return a.layer > b.layer !== x;
  return a.weight !== b.weight ? a.weight > b.weight : a.order > b.order;
};

let probe: HTMLElement | undefined;
/** What a declaration comes to on the screen, or its text if only its element could tell. */
function valueOf(name: string, { by, text }: Said) {
  if (
    /%|\d(?:em|ex|ch|lh|cap|ic|cq\w+|[sdl]?v(?:w|h|i|b|min|max))\b/.test(text)
  )
    return text;
  const key = `${name} ${by} ${text}`;
  const known = shown.get(key);
  if (known !== undefined) return known;
  if (!probe?.isConnected) {
    probe = document.createElement("div");
    probe.hidden = true;
    document.documentElement.append(probe);
  }
  // A border without a style has no width.
  probe.style.cssText = "border-style:solid";
  probe.style.setProperty(by, text);
  const style = getComputedStyle(probe);
  const names = [...text.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)];
  const value = names.every(([, own]) => style.getPropertyValue(own).trim())
    ? style.getPropertyValue(name)
    : text;
  probe.style.cssText = "";
  shown.set(key, value);
  return value;
}

/**
 * The rules that decide how an element looks now, next to its own `style`, with the styles that
 * each one decides about.
 */
export function decidingOf(node: Element): Deciding[] {
  index ??= readRules();
  const near = [...index.others];
  for (const name of node.classList)
    near.push(...(index.classes.get(name) ?? []));
  const now = near.filter(
    (r) =>
      // Nothing tells how wide a container is.
      r.sure &&
      r.media.every((m) => matchMedia(m).matches) &&
      matches(node, r.selector),
  );
  const best = new Map<string, Rule>();
  for (const rule of now)
    for (const name of rule.said.keys()) {
      const before = best.get(name);
      if (!before || beats(rule, before, name)) best.set(name, rule);
    }
  /** The place among those with the same words around it, which the file has in the same order. */
  const nth = (rule: Rule) =>
    near.filter(
      (r) =>
        r.sheet === rule.sheet &&
        r.selector === rule.selector &&
        r.media.join() === rule.media.join() &&
        r.order <= rule.order,
    ).length;
  return [...new Set(best.values())].map((rule) => {
    const names = [...best].flatMap(([name, r]) => (r === rule ? [name] : []));
    const { selector, media, sheet, weight, layer } = rule;
    const important = names.filter((name) => rule.said.get(name)!.important);
    return {
      ...{ selector: selector.slice(0, 200), media, nth: nth(rule) },
      ...(sheet && { sheet }),
      styles: names.map(camel),
      ...(important.length && { important: important.map(camel) }),
      // No rule for a single class can win over it, unless it comes later.
      ...((weight >= 100 && layer === Infinity) || important.length
        ? { strong: true as const }
        : {}),
    };
  });
}

const RULES_MAX = 24;
/** What an element looks like only under a condition, the rule that counts most last. */
export function conditionalOf(node: Element): Conditional[] | undefined {
  index ??= readRules();
  if (!index.any) return;
  const near = [...index.others];
  for (const name of node.classList)
    near.push(...(index.classes.get(name) ?? []));
  if (!near.some((r) => r.when.length)) return;
  const about = near.filter((r) => matches(node, r.test));
  const always = about.filter((r) => !r.when.length);
  const own = (node as HTMLElement).style;
  const found = about
    .filter((r) => r.when.length)
    .sort(
      (a, b) => a.layer - b.layer || a.weight - b.weight || a.order - b.order,
    )
    .flatMap((rule): Conditional[] => {
      const styles: Record<string, string> = {};
      const beaten: string[] = [];
      for (const [name, said] of rule.said) {
        const winners = always.filter(
          (r) => r.said.has(name) && beats(r, rule, name),
        );
        // A property of Nox is a class with a variable. The file has that property.
        const isProperty = (r: Rule) =>
          r.said.get(name)!.text.startsWith("var(--nox-");
        // Something else of the app always wins, so the condition makes no difference.
        if (!winners.every(isProperty)) continue;
        styles[camel(name)] = valueOf(name, said).slice(0, 200);
        const inline =
          own?.getPropertyValue(name) || own?.getPropertyValue(said.by);
        if (winners.length || (inline && !said.important))
          beaten.push(camel(name));
      }
      if (!Object.keys(styles).length) return [];
      const { className, sheet, when, selector } = rule;
      return [
        {
          by: (className ?? selector).slice(0, 120),
          ...(className !== undefined && { isClass: true as const }),
          ...(sheet && { sheet }),
          ...{ when, styles },
          ...(beaten.length && { beaten }),
          ...(rule.sure &&
            rule.media.every((m) => matchMedia(m).matches) &&
            matches(node, selector) && { applies: true as const }),
        },
      ];
    });
  return found.length ? found.slice(-RULES_MAX) : undefined;
}
