import { selectorOf } from "../client/overlay";
import type { Drawn } from "./protocol";

let known: Set<string> | undefined;
/** The style sheets of the page are others now. */
export const forgetClasses = () => (known = undefined);

/** The last part of every selector that counts whatever the width of the page is. */
function selectors() {
  const found = new Set<string>();
  const read = (sheet: { cssRules: CSSRuleList }) => {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      // It comes from another site.
      return;
    }
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule)
        for (const one of rule.selectorText.split(/,\s*/))
          found.add(one.split(" ").at(-1)!);
      else if (rule instanceof CSSImportRule)
        rule.styleSheet && read(rule.styleSheet);
      else if (
        rule instanceof CSSLayerBlockRule ||
        rule instanceof CSSSupportsRule
      )
        read(rule);
    }
  };
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets])
    read(sheet);
  return found;
}

/**
 * Those of the given classes that elements have and that no rule of the page names, at whatever
 * width or state it counts. Such an element does not look as its code says.
 */
export function unstyled(classes: readonly string[]) {
  const used = classes.filter((name) =>
    document.querySelector(`[class~="${CSS.escape(name)}"]`),
  );
  if (!used.length) return [];
  const named = new Set<string>();
  const read = (sheet: { cssRules: CSSRuleList }) => {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      return;
    }
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule)
        for (const [, name] of rule.selectorText.matchAll(
          /\.((?:\\[\da-f]{1,6}\s?|\\.|[\w-]|[^\0-\x7f])+)/gi,
        ))
          named.add(name);
      if (rule instanceof CSSImportRule)
        rule.styleSheet && read(rule.styleSheet);
      else if ("cssRules" in rule) read(rule as CSSGroupingRule);
    }
  };
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets])
    read(sheet);
  return used.filter((name) => !named.has(CSS.escape(name)));
}

/** Whether an element has a class and the page has the CSS for it, so that it shows by itself. */
function shows({ id, of }: Drawn) {
  const nodes = [...document.querySelectorAll(selectorOf(id))];
  return (
    nodes.length > 0 &&
    nodes.every((node) => node.classList.contains(of!)) &&
    (known ??= selectors()).has("." + CSS.escape(of!))
  );
}
/** What still has to be drawn, without what a class shows meanwhile. */
export const withoutShown = (commands: readonly Drawn[]) =>
  commands.some((c) => c.of)
    ? commands.filter((c) => !c.of || !shows(c))
    : [...commands];
