import ts from "typescript";
import {
  afterOnLine,
  applyChanges,
  beforeOnLine,
  closingOf,
  indentOf,
  isElement,
  isPair,
  newlineOf,
  reindent,
  startsLine,
  type Change,
  type Element,
  type Range,
} from "./layout";
import { isCondition } from "./placement";
import { heldBy } from "./structure";
import type { Style } from "./style";

// Lays out elements the way Prettier does, as far as an edit can change them. Code it does not know stays as it is.

/** What is between the tags. */
type Content =
  | { kind: "nothing" }
  /** Words, and braces between spaces, which count as words. */
  | { kind: "words"; words: string[] }
  /** Elements and braces on lines of their own, some of them after an empty line. */
  | { kind: "items"; items: { node: ts.JsxChild; apart: boolean }[] }
  /** Text next to code, which only moves as a whole. */
  | { kind: "mixed"; flat?: string };

const isBlank = (text: string) => !/[^ \t\r\n]/.test(text);
const hasBreak = (text: string) => text.includes("\n");
const isNothing = (node: ts.Expression) =>
  node.kind === ts.SyntaxKind.NullKeyword ||
  (ts.isIdentifier(node) && node.text === "undefined");
/** Prettier only fills a list of numbers. */
const isNumber = (node: ts.Expression) =>
  ts.isNumericLiteral(node) ||
  (ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.operand));
const isString = (node: ts.Node | undefined): node is ts.StringLiteral =>
  !!node && ts.isStringLiteral(node);
const exprOf = (node: ts.JsxChild) =>
  ts.isJsxExpression(node) ? node.expression : undefined;

function contentOf(node: Element): Content {
  if (!isPair(node)) return { kind: "nothing" };
  const visible = node.children.filter(
    (c) => !ts.isJsxText(c) || !isBlank(c.getFullText()),
  );
  const items: { node: ts.JsxChild; apart: boolean }[] = [];
  let apart = false;
  let mixed = visible.some(
    (c) =>
      ts.isJsxText(c) ||
      (exprOf(c) && ts.isTemplateLiteral(exprOf(c)!)) ||
      (isString(exprOf(c)) && isBlank((exprOf(c) as ts.StringLiteral).text)),
  );
  for (const child of node.children) {
    const text = ts.isJsxText(child) ? child.getFullText() : undefined;
    if (text === undefined || !isBlank(text)) {
      items.push({ node: child, apart: apart && items.length > 0 });
      apart = false;
    } else if (hasBreak(text)) apart = text.split("\n").length > 2;
    // A space on a line means one.
    else mixed = true;
  }
  if (!mixed)
    return items.length ? { kind: "items", items } : { kind: "nothing" };
  if (visible.some((c) => !ts.isJsxText(c) && !ts.isJsxExpression(c)))
    return { kind: "mixed" };
  let flat = "";
  for (const child of node.children) {
    const raw = child.getFullText();
    const text = ts.isJsxText(child);
    // Prettier would write these spaces in another way.
    if (text && /[^ \t\r\n][ \t]{2,}[^ \t\r\n]/.test(raw))
      return { kind: "mixed" };
    if (!text && hasBreak(raw)) return { kind: "mixed" };
    flat += text ? raw.replace(/[ \t\r\n]+/g, " ") : raw;
  }
  const inner = node.children.map((c) => c.getFullText()).join("");
  const [lead] = /^[ \t\r\n]*/.exec(inner)!;
  const [trail] = /[ \t\r\n]*$/.exec(inner)!;
  if ((lead && !hasBreak(lead)) || (trail && !hasBreak(trail)))
    return { kind: "mixed" };
  flat = flat.replace(/^ | $/g, "");
  const words = node.children.flatMap((c) =>
    ts.isJsxText(c)
      ? c
          .getFullText()
          .split(/[ \t\r\n]+/)
          .filter(Boolean)
      : [c.getFullText()],
  );
  return words.join(" ") === flat
    ? { kind: "words", words }
    : { kind: "mixed", flat };
}

export type Tidy = ReturnType<typeof tidier>;
export function tidier(
  ast: ts.SourceFile,
  verbatim: readonly Range[],
  style: Style,
) {
  const { columns, width } = style;
  const source = ast.text;
  const newline = newlineOf(source);
  const range = (node: ts.Node): Range => ({
    start: node.getStart(ast),
    end: node.end,
  });
  /** The source of a node whose first line moves to another indentation. */
  function moved({ start, end }: Range, indent: string) {
    const text = source.slice(start, end);
    if (!hasBreak(text)) return text;
    const changes = reindent(source, { start, end }, indent, verbatim);
    return applyChanges(
      text,
      changes.map((c) => ({
        ...c,
        start: c.start - start,
        end: c.end - start,
      })),
    ).source;
  }

  /** A literal on one line, or nothing if it has to break. */
  type Printed = { flat?: string; broken: (indent: string) => string };
  function whole(node: ts.Node): Printed {
    const text = node.getText(ast);
    return {
      flat: hasBreak(text) ? undefined : text,
      broken: (indent) => moved(range(node), indent),
    };
  }
  function literal(node: ts.Node): Printed {
    const slice = whole(node);
    const isList = ts.isArrayLiteralExpression(node);
    if (!isList && !ts.isObjectLiteralExpression(node)) return slice;
    const items = isList ? node.elements : node.properties;
    if (!items.length) return slice;
    // Comments and empty lines stay where they are.
    let end = node.getStart(ast) + 1;
    for (const item of [...items, undefined]) {
      const start = item?.getStart(ast) ?? node.end - 1;
      const gap = source.slice(end, start);
      if (!/^[\s,]*$/.test(gap) || gap.split("\n").length > 2) return slice;
      end = item?.end ?? 0;
    }
    const parts = items.map((item): Printed => {
      if (!ts.isPropertyAssignment(item)) return literal(item);
      const value = literal(item.initializer);
      const start = item.initializer.getStart(ast);
      // A comment in front of the value goes with it.
      const name = source
        .slice(item.getStart(ast), start)
        .replace(/\s*:\s*$/, ": ");
      if (hasBreak(name)) return whole(item);
      return {
        flat: value.flat === undefined ? undefined : name + value.flat,
        broken: (indent) => name + value.broken(indent),
      };
    });
    const size = (item: ts.Node) =>
      ts.isObjectLiteralExpression(item)
        ? item.properties.length
        : ts.isArrayLiteralExpression(item)
          ? item.elements.length
          : 0;
    const forced = isList
      ? items.length > 1 &&
        items.every((i) => i.kind === items[0].kind && size(i) > 1)
      : hasBreak(source.slice(node.getStart(ast), items[0].getStart(ast)));
    const flats = parts.flatMap((p) => p.flat ?? []);
    const [open, close] = isList
      ? ["[", "]"]
      : ["{" + style.pad, style.pad + "}"];
    return {
      flat:
        forced || flats.length < parts.length
          ? undefined
          : open + flats.join(", ") + close,
      broken(indent) {
        const inner = indent + style.step(indent);
        const lines: string[] = [];
        if (isList && items.length > 1 && node.elements.every(isNumber)) {
          for (const flat of flats) {
            const last = lines.at(-1);
            const next = last === undefined ? inner + flat : `${last} ${flat}`;
            if (last !== undefined && columns(next) < width)
              lines[lines.length - 1] = next + ",";
            else lines.push(inner + flat + ",");
          }
        } else
          for (const part of parts) {
            const { flat } = part;
            const fits =
              flat !== undefined && columns(inner + flat) + 1 <= width;
            lines.push(inner + (fits ? flat : part.broken(inner)) + ",");
          }
        lines.push(lines.pop()!.slice(0, style.comma ? undefined : -1));
        return [open.trim(), ...lines, indent + close.trim()].join(newline);
      },
    };
  }

  function attribute(attr: ts.JsxAttributeLike, visits: Visits): Printed {
    const held = heldBy(attr);
    if (held?.alone || held?.condition) {
      const { element: node } = held;
      const name = source.slice(held.range.start, held.value.start);
      const print = (indent: string, used: number) =>
        (held.alone ? element(node, indent, used, 0, visits) : undefined) ??
        moved(held.value, indent);
      const flat = print("", 0);
      return {
        flat: hasBreak(flat) ? undefined : `${name.trimEnd()}${flat}}`,
        broken(indent) {
          const inner = indent + style.step(indent);
          const text = print(inner, columns(inner));
          return `${name.trimEnd()}${newline}${inner}${text}${newline}${indent}}`;
        },
      };
    }
    const init = ts.isJsxAttribute(attr) ? attr.initializer : undefined;
    const expr = init && ts.isJsxExpression(init) ? init.expression : undefined;
    if (
      expr &&
      (ts.isArrayLiteralExpression(expr) ||
        ts.isObjectLiteralExpression(expr)) &&
      source.slice(init!.getStart(ast) + 1, expr.getStart(ast)) === "" &&
      expr.end === init!.end - 1
    ) {
      const value = literal(expr);
      const name = source.slice(attr.getStart(ast), expr.getStart(ast));
      return {
        flat: value.flat === undefined ? undefined : `${name}${value.flat}}`,
        broken: (indent) => `${name}${value.broken(indent)}}`,
      };
    }
    return whole(attr);
  }

  /** The opening tag, or nothing if it has comments. `after` are the columns that follow. */
  function opening(
    node: Element,
    indent: string,
    used: number,
    after: number,
    visits: Visits,
  ) {
    if (ts.isJsxFragment(node)) return node.openingFragment.getText(ast);
    const tag = ts.isJsxElement(node) ? node.openingElement : node;
    const attrs = tag.attributes.properties;
    const close = ts.isJsxElement(node) ? ">" : "/>";
    let end = tag.attributes.pos;
    const name = source.slice(tag.getStart(ast), end).trimEnd();
    if (hasBreak(name)) return;
    for (const attr of attrs) {
      if (!isBlank(source.slice(end, attr.getStart(ast)))) return;
      end = attr.end;
    }
    if (!isBlank(source.slice(end, tag.end - close.length))) return;
    if (!attrs.length) return name + (close === ">" ? ">" : " />");
    const parts = attrs.map((a) => attribute(a, visits));
    const flats = parts.flatMap((p) => p.flat ?? []);
    const flat = `${[name, ...flats].join(" ")}${close === ">" ? ">" : " />"}`;
    const [first] = attrs;
    const single =
      attrs.length === 1 &&
      ts.isJsxAttribute(first) &&
      isString(first.initializer);
    if (
      flats.length === parts.length &&
      !(style.single && attrs.length > 1) &&
      (single || used + columns(flat) + after <= width)
    )
      return flat;
    const inner = indent + style.step(indent);
    const lines = parts.map(({ flat, broken }) =>
      flat !== undefined && columns(inner + flat) <= width
        ? flat
        : broken(inner),
    );
    return (
      [name, ...lines].join(newline + inner) +
      (style.sameLine && close === ">" ? "" : newline + indent) +
      close
    );
  }

  type Visits = (node: Element) => boolean;
  /**
   * An element that starts at the column `used`, on a line with this
   * indentation, or nothing if it has something this cannot lay out.
   */
  function element(
    node: Element,
    indent: string,
    used: number,
    after: number,
    visits: Visits,
  ): string | undefined {
    if (!visits(node)) return moved(range(node), indent);
    if (!isPair(node)) return opening(node, indent, used, after, visits);
    const content = contentOf(node);
    const close = closingOf(node).getText(ast);
    if (hasBreak(close)) return;
    if (content.kind === "nothing") {
      const open = opening(node, indent, used, columns(close) + after, visits);
      return open && open + close;
    }
    const inner = indent + style.step(indent);
    const open = opening(node, indent, used, 0, visits);
    if (open === undefined) return;
    const attrs = ts.isJsxElement(node)
      ? node.openingElement.attributes.properties.length
      : 0;
    const forced =
      hasBreak(open) ||
      attrs > 1 ||
      node.children.some(isElement) ||
      node.children.filter(ts.isJsxExpression).length > 1;
    const flat =
      content.kind === "words"
        ? content.words.join(" ")
        : content.kind === "mixed"
          ? content.flat
          : content.items.map((i) => i.node.getText(ast)).join("");
    if (
      !forced &&
      flat !== undefined &&
      !hasBreak(flat) &&
      used + columns(open + flat + close) + after <= width
    )
      return open + flat + close;
    const lines: string[] = [];
    // Only between two words does a line break stand for a space.
    let isCode = false;
    if (content.kind === "words")
      for (const word of content.words) {
        const last = lines.at(-1);
        const was = isCode;
        isCode = word.startsWith("{");
        if (last !== undefined && columns(`${last} ${word}`) <= width)
          lines[lines.length - 1] = `${last} ${word}`;
        else if (last !== undefined && (was || isCode)) return;
        else lines.push(inner + word);
      }
    else if (content.kind === "items")
      for (const { node: child, apart } of content.items) {
        const text = isElement(child)
          ? element(child, inner, columns(inner), 0, visits)
          : moved(range(child), inner);
        // What cannot be laid out stays as it is.
        const kept = text ?? moved(range(child), inner);
        lines.push((apart ? newline : "") + inner + kept);
      }
    else {
      const start = isPair(node) ? node.children[0].getFullStart() : 0;
      const end = closingOf(node).getStart(ast);
      const text = source.slice(start, end);
      const [lead] = /^[ \t\r\n]*/.exec(text)!;
      const [trail] = /[ \t\r\n]*$/.exec(text)!;
      if (hasBreak(lead) && hasBreak(trail))
        lines.push(
          inner +
            moved(
              { start: start + lead.length, end: end - trail.length },
              inner,
            ),
        );
      else if (flat !== undefined && columns(inner + flat) <= width)
        lines.push(inner + flat);
      else return;
    }
    return [open, ...lines, indent + close].join(newline);
  }

  /** A condition in braces with an element in one of its branches or in both. */
  function branches(node: ts.Node, visits: Visits): Change | undefined {
    if (
      !ts.isConditionalExpression(node) ||
      !(ts.isJsxExpression(node.parent) || ts.isReturnStatement(node.parent))
    )
      return;
    const { start, end } = range(node);
    const indent = indentOf(source, start);
    const inner = indent + style.step(indent);
    const inside = (branch: ts.Expression): ts.Expression =>
      ts.isParenthesizedExpression(branch) ? inside(branch.expression) : branch;
    const [yes, no] = [inside(node.whenTrue), inside(node.whenFalse)];
    const test = node.condition.getText(ast);
    const simple = [yes, no].every(
      (n) => isElement(n) || isNothing(n) || ts.isStringLiteral(n),
    );
    // Comments keep their place.
    const signs = [
      source.slice(node.condition.end, yes.getStart(ast)),
      source.slice(yes.end, no.getStart(ast)),
      source.slice(no.end, end),
    ];
    if (
      !simple ||
      hasBreak(test) ||
      signs.some((sign) => !/^[\s()?:]*$/.test(sign))
    )
      return;
    const print = (n: ts.Expression, indent: string, used: number) =>
      isElement(n) ? element(n, indent, used, 0, visits) : n.getText(ast);
    const flats = [yes, no].map((n) => print(n, indent, 0));
    const [a, b] = flats;
    const before = columns(beforeOnLine(source, start));
    const after = columns(afterOnLine(source, end).replace(/\r$/, ""));
    const flat = `${test} ? ${a} : ${b}`;
    if (
      a !== undefined &&
      b !== undefined &&
      !hasBreak(flat) &&
      before + columns(flat) + after <= width
    )
      return { start, end, text: flat };
    const parts = [yes, no].map((n) => {
      if (isNothing(n)) return n.getText(ast);
      const text = print(n, inner, columns(inner));
      return text && `(${newline}${inner}${text}${newline}${indent})`;
    });
    if (parts.includes(undefined)) return;
    return { start, end, text: `${test} ? ${parts[0]} : ${parts[1]}` };
  }

  /** Where an element is in the code around it. */
  function lay(node: Element, visits: Visits): Change | undefined {
    const own = range(node);
    let outer: ts.Node = node;
    while (ts.isParenthesizedExpression(outer.parent)) outer = outer.parent;
    const { parent } = outer;
    const region = range(outer);
    const before = beforeOnLine(source, region.start);
    const after = afterOnLine(source, region.end).replace(/\r$/, "");
    const indent = indentOf(source, region.start);
    const at = (range: Range, text: string | undefined) =>
      text === undefined ? undefined : { ...range, text };
    if (isElement(parent) || (outer === node && isBlank(before))) {
      if (!isBlank(before) || (isElement(parent) && !isBlank(after))) return;
      if (
        !isElement(parent) &&
        !ts.isArrayLiteralExpression(parent) &&
        !ts.isCallExpression(parent)
      )
        return;
      return at(
        own,
        element(node, indent, columns(indent), columns(after), visits),
      );
    }
    const isBody = ts.isArrowFunction(parent) && parent.body === outer;
    const wraps =
      isBody ||
      ts.isReturnStatement(parent) ||
      ts.isExportAssignment(parent) ||
      (ts.isVariableDeclaration(parent) && parent.initializer === outer) ||
      (ts.isPropertyAssignment(parent) && parent.initializer === outer) ||
      (ts.isBinaryExpression(parent) &&
        isCondition(parent) &&
        parent.right === outer &&
        ts.isJsxExpression(parent.parent));
    // A callback in braces always has its element on lines of its own.
    const always =
      isBody &&
      ts.isCallExpression(parent.parent) &&
      ts.isJsxExpression(parent.parent.parent);
    const open = afterOnLine(source, region.start + 1);
    const inParens =
      outer !== node &&
      isBlank(open) &&
      startsLine(source, own.start) &&
      startsLine(source, region.end - 1);
    if (!wraps) {
      const both = branches(parent, visits);
      if (both) return both;
      if (!inParens) return;
      const inner = indentOf(source, own.start);
      return at(own, element(node, inner, columns(inner), 0, visits));
    }
    // The braces of a property get lines of their own first.
    const value = isBody ? undefined : valueOf(node);
    if (value && !startsLine(source, value.start)) return;
    const flat = always
      ? undefined
      : element(node, indent, columns(before), columns(after), visits);
    if (flat !== undefined && !hasBreak(flat)) return at(region, flat);
    const inner = indent + style.step(indent);
    const text = element(node, inner, columns(inner), 0, visits);
    return at(region, text && `(${newline}${inner}${text}${newline}${indent})`);
  }

  /** The value of a property that shows an element under a condition. */
  function valueOf(node: Element) {
    let outer: ts.Node = node;
    while (
      outer.parent &&
      !ts.isJsxExpression(outer.parent) &&
      !isElement(outer.parent)
    )
      outer = outer.parent;
    const attr = outer.parent?.parent;
    const held = attr && ts.isJsxAttribute(attr) ? heldBy(attr) : undefined;
    return held?.condition && held.element === node ? held.value : undefined;
  }
  /** The element that has another one as the whole value of a property. */
  function ownerOf(node: Element): Element | undefined {
    const attr = node.parent.parent;
    if (!attr || !ts.isJsxAttribute(attr) || !heldBy(attr)?.alone) return;
    const tag = attr.parent.parent;
    return ts.isJsxSelfClosingElement(tag) ? tag : (tag.parent as Element);
  }
  const elements = new Map<number, Element>();
  (function visit(node: ts.Node) {
    if (isElement(node)) elements.set(node.getStart(ast), node);
    ts.forEachChild(node, visit);
  })(ast);
  const lineOf = (at: number) =>
    beforeOnLine(source, at) + afterOnLine(source, at).replace(/\r$/, "");
  /** Whether the line has no room for what is on it. */
  const isLong = (at: number) => columns(lineOf(at)) > width;
  /** Whether Prettier would leave an element as it is, apart from what is inside of it. */
  function isTidy(at: number) {
    let node = elements.get(at);
    const chain = [node];
    // The tag lays out the value of a property.
    for (let owner = node && ownerOf(node); owner; owner = ownerOf(owner))
      chain.push((node = owner));
    const laid = node && lay(node, (n) => chain.includes(n));
    return !!laid && laid.text === source.slice(laid.start, laid.end);
  }

  /** The elements around one that start on the same line. */
  function around(at: number) {
    const found: number[] = [];
    const line = at - beforeOnLine(source, at).length;
    // How a property breaks depends on the tag that has it.
    let held = false;
    for (let p = elements.get(at)?.parent; p; p = p.parent) {
      if (isElement(p) && (held || p.getStart(ast) >= line))
        found.push(p.getStart(ast));
      if (isElement(p)) held = false;
      if (ts.isJsxAttribute(p)) held = true;
    }
    return found;
  }

  /**
   * Lays out the elements in `tidy`, and the lines with the elements in `long`
   * if they are too long. It takes another round to reach an element inside of
   * code inside of another one.
   */
  function arrange(tidy: ReadonlySet<number>, long: ReadonlySet<number>) {
    const changes: Change[] = [];
    const reached = new Set<number>();
    const add = (node: Element, visits: Visits) => {
      const visited: number[] = [];
      const laid = lay(node, (n) => {
        const visit = visits(n);
        if (visit) visited.push(n.getStart(ast));
        return visit;
      });
      if (!laid) return false;
      for (const at of visited) reached.add(at);
      if (
        source.slice(laid.start, laid.end) !== laid.text &&
        changes.every((c) => laid.end <= c.start || c.end <= laid.start)
      )
        changes.push(laid);
      return true;
    };
    for (const [at, node] of elements)
      if (tidy.has(at) && !reached.has(at))
        add(node, (n) => tidy.has(n.getStart(ast)));
    for (const at of [...long, ...tidy]) {
      const node = elements.get(at);
      if (!node || reached.has(at) || !isLong(at)) continue;
      const line = at - beforeOnLine(source, at).length;
      const starts = (n: Element) => {
        const start = n.getStart(ast);
        return start - beforeOnLine(source, start).length === line;
      };
      // The outermost element on the line that can be laid out.
      for (const start of [...around(at).reverse(), at]) {
        const outer = elements.get(start)!;
        if (starts(outer) && add(outer, starts)) break;
      }
    }
    return changes;
  }
  return {
    isTidy,
    isLong,
    around,
    arrange,
    /** Where every element starts, in order. */
    starts: [...elements.keys()],
  };
}
