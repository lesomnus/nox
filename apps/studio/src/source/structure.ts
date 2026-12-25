import ts from "typescript";
import type { ComponentName } from "../../../../tooling/catalog";
import { lastOf } from "./array";
import { EditError } from "./error";
import {
  afterOnLine,
  isElement,
  isPair,
  newlineOf,
  type Change,
  type Edited,
  type Element,
  type Range,
} from "./layout";
import { isCondition } from "./placement";
import { isNameTaken } from "./scope";
import type { Style } from "./style";

// Names under which this file can refer to Nox components.
export type NoxImports = {
  names: Map<string, ComponentName>;
  namespaces: Set<string>;
  // The first value import with names in braces, which can take another one.
  extendable?: ts.NamedImports;
};

/** A child that shows one element, or nothing, or one for every item of a list. */
export type Slot = Range & {
  node: ts.JsxChild;
  element: Element;
  /** Code shows the element once for every item. */
  list: boolean;
};
const bare = (node: ts.Node): ts.Node =>
  ts.isParenthesizedExpression(node) ? bare(node.expression) : node;
const isNothing = (node: ts.Node) =>
  ["null", "undefined", "false"].includes(bare(node).getText());
const hasElement = (node: ts.Node): boolean =>
  isElement(node) || (ts.forEachChild(node, hasElement) ?? false);
/** The only element an expression can show, if code does nothing else with it. */
function shown(expr: ts.Node): Pick<Slot, "element" | "list"> | undefined {
  const node = bare(expr);
  if (isElement(node)) return { element: node, list: false };
  if (ts.isBinaryExpression(node))
    return isCondition(node) && !hasElement(node.left)
      ? shown(node.right)
      : undefined;
  if (ts.isConditionalExpression(node)) {
    const { condition, whenTrue, whenFalse } = node;
    if (hasElement(condition)) return;
    if (isNothing(whenFalse)) return shown(whenTrue);
    return isNothing(whenTrue) ? shown(whenFalse) : undefined;
  }
  if (!ts.isCallExpression(node)) return;
  // items.map((item) => <Row />)
  const { expression: callee, arguments: args } = node;
  const [callback] = args;
  if (
    !ts.isPropertyAccessExpression(callee) ||
    callee.name.text !== "map" ||
    hasElement(callee.expression) ||
    args.length !== 1 ||
    !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
  )
    return;
  const { body } = callback;
  const [only] = ts.isBlock(body) ? body.statements : [];
  const value = !ts.isBlock(body)
    ? body
    : body.statements.length === 1 && ts.isReturnStatement(only)
      ? only.expression
      : undefined;
  const found = value && shown(value);
  return found && { ...found, list: true };
}
/** A property whose value shows one element, or nothing, or one for every item of a list. */
export type Held = {
  /** The attribute. */
  range: Range;
  prop: string;
  /** What is between the braces. */
  value: Range;
  element: Element;
  /** Nothing else is between the braces. */
  alone: boolean;
  /** A condition is between the braces, and nothing else. */
  condition: boolean;
  list: boolean;
};
/** The element that is the value of a property. */
export function heldBy(attr: ts.JsxAttributeLike): Held | undefined {
  if (!ts.isJsxAttribute(attr)) return;
  const init = attr.initializer;
  if (!init || !ts.isJsxExpression(init) || !init.expression) return;
  const { expression } = init;
  const found = shown(expression);
  if (!found) return;
  const { text } = attr.getSourceFile();
  const value = { start: expression.getStart(), end: expression.end };
  const only =
    !text.slice(init.getStart() + 1, value.start).trim() &&
    !text.slice(value.end, init.end - 1).trim();
  return {
    ...found,
    range: { start: attr.getStart(), end: attr.end },
    prop: attr.name.getText(),
    value,
    alone: only && found.element === expression,
    condition: only && isCondition(expression),
  };
}
/** The children that can change places, in order. */
export function slotsOf(parent: ts.Node): Slot[] {
  if (!isPair(parent)) return [];
  return parent.children.flatMap((node): Slot[] => {
    const range = { start: node.getStart(), end: node.end };
    if (isElement(node))
      return [{ ...range, node, element: node, list: false }];
    if (!ts.isJsxExpression(node) || !node.expression || node.dotDotDotToken)
      return [];
    const found = shown(node.expression);
    return found ? [{ ...range, node, ...found }] : [];
  });
}

// Never move a child through an expression or a comment whose ownership is unclear.
export function reorderableChildren(parent: ts.Node) {
  if (!isPair(parent)) return [];
  const slots = slotsOf(parent);
  const visible = parent.children.filter(
    (n) => !ts.isJsxText(n) || n.text.trim(),
  );
  return visible.length === slots.length ? slots : [];
}

/** The branch of a condition that an element is, with its parentheses, if the other one stays. */
export function branchOf(node: ts.Node): Range | undefined {
  let branch = node;
  while (ts.isParenthesizedExpression(branch.parent)) branch = branch.parent;
  const { parent } = branch;
  return ts.isConditionalExpression(parent) && parent.condition !== branch
    ? { start: branch.getStart(), end: branch.end }
    : undefined;
}

export function move(
  source: string,
  parent: ts.Node,
  node: Element,
  to: Element,
): Edited {
  const group = reorderableChildren(parent);
  const from = group.findIndex((slot) => slot.element === node);
  const target = group.findIndex((slot) => slot.element === to);
  if (from < 0 || target < 0)
    throw new EditError(
      "not_siblings",
      "Only direct siblings in a container can be reordered.",
    );
  const ordered = [...group];
  ordered.splice(target, 0, ...ordered.splice(from, 1));
  // Whitespace between the siblings stays where it is.
  const moved: { from: Range; start: number }[] = [];
  let end = group[0].start;
  let result = source.slice(0, end);
  group.forEach((slot, i) => {
    const from = ordered[i];
    result += source.slice(end, slot.start);
    moved.push({ from, start: result.length });
    result += source.slice(from.start, from.end);
    end = slot.end;
  });
  return {
    source: result + source.slice(end),
    locate(at) {
      const owner = moved.find(({ from }) => from.start <= at && at < from.end);
      return owner ? owner.start + at - owner.from.start : at;
    },
  };
}

/** Adds names to an import, on lines of their own if one line has no room for them. */
export function extendImport(
  source: string,
  imports: ts.NamedImports,
  names: readonly string[],
  { columns, width, step, comma, pad }: Style,
): Change {
  const { elements } = imports;
  const last = elements.at(-1)!;
  // Repeat the spacing in front of the last name so that one name per line stays that way.
  const space = /\s*$/.exec(source.slice(0, last.getStart()))![0];
  const line = /\r?\n[^\n]*$/.exec(space)?.[0];
  const separator = line ?? (elements.length > 1 ? space : " ");
  const text = names.map((name) => "," + separator + name).join("");
  const added = { start: last.end, end: last.end, text };
  const start = imports.getStart();
  const list = source.slice(start + 1, imports.end - 1);
  if (list.includes("\n") || /\/[*/]/.test(list)) return added;
  const head = source.slice(source.lastIndexOf("\n", start) + 1, start);
  const tail = afterOnLine(source, imports.end).replace(/\r$/, "");
  const old = columns(head + source.slice(start, imports.end) + tail);
  if (old > width || old + columns(text) <= width) return added;
  const newline = newlineOf(source);
  const all = [...elements.map((e) => e.getText()), ...names];
  return {
    start,
    end: imports.end,
    text: `{${all.map((name) => newline + step(head) + name).join(",")}${comma}${newline}}`,
  };
}

/** The name a component has in this file, and the name to import if it has none. */
export function reference(
  file: ts.SourceFile,
  name: ComponentName,
  imports: NoxImports,
  isShadowed: (name: string) => boolean,
): { tag: string; missing?: string } {
  const existing =
    [...imports.names.keys()].find(
      (local) => imports.names.get(local) === name && !isShadowed(local),
    ) ??
    [...imports.namespaces]
      .filter((local) => !isShadowed(local))
      .map((local) => `${local}.${name}`)[0];
  if (existing) return { tag: existing };
  if (isNameTaken(file, name))
    throw new EditError(
      "name_conflict",
      `${name} already means something else in this file. Import it from Nox under an alias first.`,
    );
  return { tag: name, missing: name };
}

/** Adds an import after the last one, or in front of everything but directives. */
export function newImport(
  source: string,
  file: ts.SourceFile,
  clause: string,
  module: string,
  { end: semicolon }: Style,
): Change {
  const newline = newlineOf(source);
  const { statements } = file;
  const last = lastOf(statements, (s) => ts.isImportDeclaration(s));
  if (last && ts.isImportDeclaration(last)) {
    const quote = last.moduleSpecifier.getText()[0];
    const end = last.getText().endsWith(";") ? ";" : "";
    const text = `${newline}import ${clause} from ${quote}${module}${quote}${end}`;
    return { start: last.end, end: last.end, text };
  }
  const directive = statements.findIndex(
    (s) => !ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression),
  );
  const at = directive > 0 ? statements[directive - 1].end : 0;
  const text = `import ${clause} from "${module}"${semicolon}`;
  return {
    start: at,
    end: at,
    text: at ? newline + text : text + newline,
  };
}
