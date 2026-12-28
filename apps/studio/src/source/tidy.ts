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
  /** Elements and braces on lines of their own, some of them after an empty line. */
  | { kind: "items"; items: { node: ts.JsxChild; apart: boolean }[] }
  /** Text, with what is next to it: a piece, a gap, a piece and so on. */
  | { kind: "flow"; parts: Part[] }
  /** What only moves as a whole. */
  | { kind: "mixed"; flat?: string };
/** A word, an element or braces. */
type Piece = string | Exclude<ts.JsxChild, ts.JsxText>;
/**
 * What is between two pieces: a space that a line break can stand for, nothing, a line break, or a
 * space that a line break needs as code.
 */
type Gap = "word" | "none" | "line" | "space";
type Part = { piece?: Piece } | Gap;

const isBare = (part: Part | undefined) =>
  typeof part === "object" && part.piece === undefined;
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
/** A name, or a property of one. */
const isPath = (node: ts.Expression): boolean =>
  ts.isIdentifier(node) ||
  (ts.isPropertyAccessExpression(node) &&
    !node.questionDotToken &&
    isPath(node.expression));
/** One item of a list that has a name, by its number. */
const isItem = (node: ts.Expression) =>
  ts.isElementAccessExpression(node) &&
  !node.questionDotToken &&
  ts.isNumericLiteral(node.argumentExpression) &&
  isPath(node.expression);
/** Something that Prettier would never break. */
const isShort = (node: ts.Expression): boolean =>
  isPath(node) ||
  isNumber(node) ||
  ts.isStringLiteral(node) ||
  node.kind === ts.SyntaxKind.TrueKeyword ||
  node.kind === ts.SyntaxKind.FalseKeyword ||
  node.kind === ts.SyntaxKind.NullKeyword ||
  (ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.ExclamationToken &&
    isPath(node.operand)) ||
  (ts.isArrowFunction(node) &&
    !ts.isBlock(node.body) &&
    !ts.isArrowFunction(node.body) &&
    isShort(node.body));
/** A function that calculates something with one sign, which has to stay on a line. */
const isSum = (node: ts.Expression) =>
  ts.isArrowFunction(node) &&
  ts.isBinaryExpression(node.body) &&
  node.body.operatorToken.kind !== ts.SyntaxKind.CommaToken &&
  !(
    node.body.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    node.body.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  ) &&
  isShort(node.body.left) &&
  isShort(node.body.right);
/** Whether the value of a member goes below its name where it has no room. */
const goesBelow = (node: ts.Expression) =>
  ts.isObjectLiteralExpression(node)
    ? !node.properties.length
    : ts.isArrayLiteralExpression(node)
      ? !node.elements.length
      : isShort(node) &&
        !ts.isArrowFunction(node) &&
        !ts.isNumericLiteral(node) &&
        node.kind !== ts.SyntaxKind.TrueKeyword &&
        node.kind !== ts.SyntaxKind.FalseKeyword;
/** A name that can be missing, and what is there instead, if braces have nothing else. */
function fallbackOf(node: ts.Expression | undefined) {
  if (
    !node ||
    !ts.isBinaryExpression(node) ||
    node.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken ||
    !(isPath(node.left) || isItem(node.left)) ||
    !isShort(node.right)
  )
    return;
  const { text } = node.getSourceFile();
  const { left, right, parent } = node;
  const between = [
    text.slice(parent.getStart() + 1, left.getStart()),
    text.slice(left.end, right.getStart()).replace("??", ""),
    text.slice(right.end, parent.end - 1),
  ];
  return between.every(isBlank)
    ? ([left.getText(), right.getText()] as const)
    : undefined;
}
const exprOf = (node: ts.JsxChild) =>
  ts.isJsxExpression(node) ? node.expression : undefined;
/** A name or another short value that braces have nothing else than. */
function shortOf(node: ts.JsxChild) {
  const expr = exprOf(node);
  if (
    !expr ||
    !isShort(expr) ||
    ts.isArrowFunction(expr) ||
    (isString(expr) && isBlank(expr.text))
  )
    return;
  const { text } = node.getSourceFile();
  const between =
    text.slice(node.getStart() + 1, expr.getStart()) +
    text.slice(expr.end, node.end - 1);
  const short = expr.getText();
  return isBlank(between) && !hasBreak(short) ? short : undefined;
}
/** The function that a call has as its only argument, if that call is a name without another one. */
function callOf(arrow: ts.ArrowFunction) {
  const call = arrow.parent;
  const isName = (node: ts.Expression): boolean =>
    ts.isPropertyAccessExpression(node)
      ? isName(node.expression)
      : ts.isIdentifier(node);
  return ts.isCallExpression(call) &&
    call.arguments.length === 1 &&
    !call.questionDotToken &&
    !call.typeArguments &&
    !arrow.type &&
    isName(call.expression)
    ? call
    : undefined;
}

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
  const [only] = visible;
  // Prettier never breaks around one.
  if (
    visible.length === 1 &&
    exprOf(only) &&
    ts.isTemplateLiteral(exprOf(only)!)
  ) {
    const flat = node.children
      .map((c) =>
        c.getFullText().replace(/[ \t\r\n]+/g, ts.isJsxText(c) ? " " : "$&"),
      )
      .join("");
    return { kind: "mixed", flat: hasBreak(flat) ? undefined : flat.trim() };
  }
  // Prettier would write these spaces in another way.
  if (
    node.children.some(
      (c) =>
        ts.isJsxText(c) &&
        /[^ \t\r\n][ \t]{2,}[^ \t\r\n]/.test(c.getFullText()),
    )
  )
    return { kind: "mixed" };
  return { kind: "flow", parts: flowOf(node.children) };
}

const isSpace = (node: ts.JsxChild) => {
  const expr = exprOf(node);
  return isString(expr) && expr.text === " " && node.getText().length === 5;
};
const textOf = (node: ts.JsxChild | undefined) =>
  !node
    ? undefined
    : ts.isJsxText(node)
      ? node.getFullText()
      : isSpace(node)
        ? " "
        : undefined;
/** What Prettier can break inside of. */
const isGroup = (piece: Piece | undefined) =>
  !!piece &&
  typeof piece !== "string" &&
  (!isElement(piece) ||
    ts.isJsxFragment(piece) ||
    (ts.isJsxElement(piece) && piece.children.length > 0) ||
    (ts.isJsxElement(piece) ? piece.openingElement : piece).attributes
      .properties.length > 0);
/** Text that is more than a line break between two elements. */
const isMeant = (text: string | undefined): text is string =>
  text !== undefined && !(isBlank(text) && hasBreak(text));

/** The pieces and gaps of text, in the steps of `printJsxChildren` of Prettier. */
function flowOf(children: readonly ts.JsxChild[]): Part[] {
  const parts: Part[] = [{}];
  const gap = (gap: Gap) => parts.push(gap, {});
  const isTag = (node: ts.JsxChild | undefined) =>
    !!node && ts.isJsxSelfClosingElement(node);
  const afterSpace = (word: string, next?: ts.JsxChild): Gap =>
    word.length === 1 && !isTag(next) ? "none" : "line";
  const afterWord = (word: string, node: ts.JsxChild, next?: ts.JsxChild) =>
    (isTag(node) || isTag(next)) && word.length !== 1 ? "line" : "none";
  children.forEach((child, i) => {
    const next = children[i + 1];
    const text = textOf(child);
    if (text === undefined) {
      parts[parts.length - 1] = { piece: child as Piece };
      const after = textOf(next);
      gap(
        isMeant(after)
          ? afterWord(
              after.split(/[ \t\r\n]+/).find(Boolean) ?? "",
              child,
              next,
            )
          : "line",
      );
      return;
    }
    if (isBlank(text) && hasBreak(text)) {
      if (text.split("\n").length > 2) gap("line");
      return;
    }
    const words = text.split(/[ \t\r\n]+/).filter(Boolean);
    const [lead] = /^[ \t\r\n]*/.exec(text)!;
    if (lead) gap(hasBreak(lead) ? afterSpace(words[0], next) : "space");
    if (!words.length) return;
    words.forEach((word, i) => {
      if (i) gap("word");
      parts[parts.length - 1] = { piece: word };
    });
    const last = words.at(-1)!;
    const [trail] = /[ \t\r\n]*$/.exec(text)!;
    if (!trail) gap(afterWord(last, child, next));
    else gap(hasBreak(trail) ? afterSpace(last, next) : "space");
  });
  // Two gaps with nothing between them are one.
  for (let i = parts.length - 4; i > 0; i -= 2) {
    const [one, two] = [parts[i], parts[i + 2]];
    if (!isBare(parts[i + 1])) continue;
    if (two === "space" || (one !== two && one !== "space")) parts.splice(i, 2);
    else if (one === "space") parts.splice(i + 1, 2);
    else if (one === "line") parts.splice(i, 2);
  }
  const isLoose = (part: Part | undefined) =>
    typeof part === "string" ? part !== "space" : isBare(part);
  while (parts.length && isLoose(parts.at(-1))) parts.pop();
  while (parts.length > 1 && isLoose(parts[0]) && isLoose(parts[1]))
    parts.splice(0, 2);
  return parts;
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
  const space = `{${style.quoted(" ")}}`;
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
      const { flat } = value;
      const below =
        flat !== undefined &&
        goesBelow(item.initializer) &&
        /^[^/]*: $/.test(name) &&
        // Prettier leaves it where that would save next to nothing.
        columns(name.slice(0, -2)) >= columns("\t") + 3;
      return {
        flat: flat === undefined ? undefined : name + flat,
        broken: (indent) =>
          below
            ? `${name.trimEnd()}${newline}${indent}${style.step(indent)}${flat}`
            : name + value.broken(indent),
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
      : style.keepsBreaks &&
        hasBreak(source.slice(node.getStart(ast), items[0].getStart(ast)));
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
            const comma = part === parts.at(-1) ? style.comma : ",";
            const fits =
              flat !== undefined && columns(inner + flat + comma) <= width;
            lines.push(inner + (fits ? flat : part.broken(inner)) + ",");
          }
        lines.push(lines.pop()!.slice(0, style.comma ? undefined : -1));
        return [open.trim(), ...lines, indent + close.trim()].join(newline);
      },
    };
  }

  /** A property of a property, which has lines for the names that have no room next to the others. */
  function chained(text: string, indent: string, end = "") {
    if (!/^[\p{L}\p{N}_$]+(\.[\p{L}\p{N}_$]+){2,}$/u.test(text)) return text;
    const [first, ...names] = text.split(".");
    let line = indent + first;
    const lines: string[] = [];
    names.forEach((name, i) => {
      const next = `${line}.${name}`;
      const after = i === names.length - 1 ? end : "";
      if (columns(next + after) <= width) line = next;
      else {
        lines.push(line);
        line = `${indent}${style.step(indent)}.${name}`;
      }
    });
    return [...lines, line].join(newline).slice(indent.length);
  }
  /** The same on a line of its own in braces. */
  function deeperPath(text: string, indent: string) {
    const inner = indent + style.step(indent);
    return inner + chained(text, inner);
  }

  /** The names of parameters between parentheses, which can have lines of their own. */
  function parametersOf({
    parameters: all,
    equalsGreaterThanToken: arrow,
  }: ts.ArrowFunction) {
    if (!all.length) return;
    const names = all.map((p) => p.getText(ast));
    const start = source.lastIndexOf("(", all[0].getStart(ast));
    // They can be on one line or on their own.
    const text = source.slice(start, arrow.end).replace(/[ \t\r\n]+/g, "");
    return text.replace(/,(?=\)=>$)/, "") === `(${names.join(",")})=>` &&
      all.every(
        (p) => ts.isIdentifier(p.name) && p.getText(ast) === p.name.text,
      )
      ? { start, names, flat: `(${names.join(", ")}) =>` }
      : undefined;
  }
  /** An argument on one line, with its parts if it is a function. */
  function argumentOf(arg: ts.Expression) {
    const text = arg.getText(ast);
    if (!ts.isArrowFunction(arg)) return { text };
    const start = arg.getStart(ast);
    const raw = source.slice(start, arg.body.getStart(ast)).trimEnd();
    if (/\/[/*]/.test(raw)) return { text };
    const parameters = parametersOf(arg);
    const sign = parameters
      ? source.slice(start, parameters.start) + parameters.flat
      : raw;
    const body = arg.body.getText(ast);
    return { text: `${sign} ${body}`, sign, body, parameters };
  }
  /** A handler that is one call, which can go below its parameters and have its arguments below. */
  function handler(attr: ts.JsxAttributeLike): Printed | undefined {
    const init = ts.isJsxAttribute(attr) ? attr.initializer : undefined;
    const expr = init && ts.isJsxExpression(init) ? init.expression : undefined;
    if (!expr || !ts.isArrowFunction(expr)) return;
    const { body, equalsGreaterThanToken: arrow } = expr;
    const start = attr.getStart(ast);
    const parameters = parametersOf(expr);
    const head = parameters
      ? source.slice(start, parameters.start) + parameters.flat
      : source.slice(start, arrow.end);
    /** The start with the parameters below it, if they have no room next to it. */
    const headAt = (indent: string) => {
      if (!parameters || columns(indent + head) <= width) return head;
      const inner = newline + indent + style.step(indent);
      const names = parameters.names.join("," + inner);
      const before = source.slice(start, parameters.start + 1);
      return `${before}${inner}${names}${style.last}${newline}${indent}) =>`;
    };
    /** The body next to the parameters, if those are below their start and leave room. */
    const beside = (indent: string, body: string) => {
      const head = headAt(indent);
      return hasBreak(head) && columns(`${indent}) => ${body}}`) <= width
        ? `${head} ${body}}`
        : undefined;
    };
    if (
      !ts.isBlock(body) &&
      !ts.isArrowFunction(body) &&
      isShort(body) &&
      isBlank(source.slice(arrow.end, body.getStart(ast))) &&
      isBlank(source.slice(body.end, init!.end - 1)) &&
      !hasBreak(head)
    ) {
      const value = body.getText(ast);
      return {
        flat: `${head} ${value}}`,
        broken: (indent) =>
          beside(indent, value) ??
          `${headAt(indent)}${newline}${indent}${style.step(indent)}${value}${newline}${indent}}`,
      };
    }
    if (!ts.isCallExpression(body) || body.questionDotToken) return;
    const { expression: callee, arguments: args } = body;
    const called = source.slice(callee.getStart(ast), callee.end);
    const given = args.map(argumentOf);
    const parts = given.map((arg) => arg.text);
    const between = [
      source.slice(arrow.end, body.getStart(ast)),
      source.slice(body.end, init!.end - 1),
      source
        .slice(callee.end, args[0]?.getStart(ast) ?? body.end)
        .replace("(", ""),
      ...args.map((arg, i) =>
        source.slice(arg.end, args[i + 1]?.getStart(ast) ?? body.end - 1),
      ),
    ];
    if (
      [head, called, ...parts].some(hasBreak) ||
      // Comments and types keep their place.
      between.some((text, i) =>
        i === 2 && !args.length ? text.trim() !== ")" : !/^[\s,]*$/.test(text),
      ) ||
      !isPath(callee) ||
      !args.every((arg) => isShort(arg) || isSum(arg))
    )
      return;
    const call = `${called}(${parts.join(", ")})`;
    return {
      flat: `${head} ${call}}`,
      broken(indent) {
        const near = beside(indent, call);
        if (near) return near;
        const inner = indent + style.step(indent);
        const deeper = inner + style.step(inner);
        const text =
          !args.length || columns(inner + call) <= width
            ? call
            : [
                `${called}(`,
                ...given.map(({ text, sign, body, parameters }, i) => {
                  const end = i < parts.length - 1 ? "," : style.last;
                  const line = deeper + text + end;
                  if (columns(line) <= width) return line;
                  if (!sign) return deeper + chained(text, deeper, end) + end;
                  const below = newline + deeper + style.step(deeper);
                  if (!parameters || columns(deeper + sign) <= width)
                    return deeper + sign + below + body + end;
                  // They have no room next to each other either.
                  const before =
                    deeper + sign.slice(0, -parameters.flat.length);
                  const names = parameters.names.join("," + below);
                  const close = `${deeper}) =>`;
                  const isBeside = columns(`${close} ${body}${end}`) <= width;
                  return `${before}(${below}${names}${style.last}${newline}${close}${isBeside ? " " : below}${body}${end}`;
                }),
                `${inner})`,
              ].join(newline);
        return `${headAt(indent)}${newline}${inner}${text}${newline}${indent}}`;
      },
    };
  }

  function attribute(attr: ts.JsxAttributeLike, visits: Visits): Printed {
    const handled = handler(attr);
    if (handled) return handled;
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
    const fallback = fallbackOf(expr);
    if (fallback && !hasBreak(fallback[0])) {
      const name = source.slice(attr.getStart(ast), init!.getStart(ast) + 1);
      const flat = fallback.join(" ?? ");
      return {
        flat: `${name}${flat}}`,
        broken(indent) {
          const inner = indent + style.step(indent);
          const text =
            columns(inner + flat) <= width
              ? flat
              : fallback.join(` ??${newline}${inner}`);
          return `${name}${newline}${inner}${text}${newline}${indent}}`;
        },
      };
    }
    // Even a number goes below its braces where it has no room.
    if (
      expr &&
      isShort(expr) &&
      !ts.isArrowFunction(expr) &&
      isBlank(source.slice(init!.getStart(ast) + 1, expr.getStart(ast))) &&
      isBlank(source.slice(expr.end, init!.end - 1))
    ) {
      const name = source.slice(attr.getStart(ast), init!.getStart(ast) + 1);
      const value = expr.getText(ast);
      if (!hasBreak(name + value))
        return {
          flat: `${name}${value}}`,
          broken: (indent) =>
            `${name}${newline}${deeperPath(value, indent)}${newline}${indent}}`,
        };
    }
    return whole(attr);
  }

  /** Braces between tags that start at the column `used`. */
  function braced(node: ts.JsxChild, indent: string, used: number, after = 0) {
    const short = shortOf(node);
    if (short !== undefined)
      return used + columns(short) + 2 + after <= width
        ? `{${short}}`
        : `{${newline}${deeperPath(short, indent)}${newline}${indent}}`;
    const [name, value] = fallbackOf(exprOf(node)) ?? [];
    if (name === undefined || hasBreak(name)) return moved(range(node), indent);
    const flat = `{${name} ?? ${value}}`;
    return used + columns(flat) + after <= width
      ? flat
      : `{${name} ??${newline}${indent}${style.step(indent)}${value}}`;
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
    // The bracket can be behind the last one.
    const bracket = style.sameLine && close === ">" ? parts.length - 1 : -1;
    const lines = parts.map(({ flat, broken }, i) =>
      flat !== undefined &&
      columns(inner + flat) + (i === bracket ? 1 + after : 0) <= width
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
  /** What the gaps are on a line. */
  const gaps: Record<Gap, string> = {
    word: " ",
    none: "",
    line: "",
    space: " ",
  };
  /** Text on as few lines as it takes, the first one after the indentation. */
  function fill(parts: readonly Part[], indent: string, visits: Visits) {
    const pieces: { before?: boolean; piece?: Piece; after?: boolean }[] = [{}];
    const between: { gap: Gap; code?: boolean }[] = [];
    parts.forEach((part, i) => {
      const last = pieces.at(-1)!;
      if (typeof part !== "string") {
        last.piece = part.piece;
        return;
      }
      const isFirst = i === 1 && isBare(parts[0]);
      if (part === "space") {
        if (isFirst && parts.length > 2) {
          between.push({ gap: "line", code: true });
          pieces.push({});
          return;
        }
        if (i === parts.length - 1) {
          last.after = true;
          return;
        }
        if (isBare(parts[i - 1]) && parts[i - 2] === "line") {
          last.before = true;
          return;
        }
      }
      between.push({ gap: part });
      pieces.push({});
    });
    /** With `next`, the piece is laid out on its own for that many columns behind it. */
    const print = (
      { before, piece, after }: (typeof pieces)[0],
      used: number,
      next?: number,
    ) => {
      const lead = before ? space : "";
      const start = used + columns(lead);
      // Prettier puts a space at the end and the piece in front of it together.
      const behind = next ?? (after ? columns(space) : 0);
      const laid = (own: boolean) =>
        piece !== undefined && typeof piece !== "string" && isElement(piece)
          ? element(
              ...([piece, indent, start, behind] as const),
              (node) => (own && node === piece) || visits(node),
            )
          : undefined;
      const print = (own: boolean) =>
        piece === undefined || typeof piece === "string"
          ? (piece ?? "")
          : (laid(own) ?? braced(piece, indent, start, behind));
      let text = print(next !== undefined);
      if (after && !hasBreak(text) && start + columns(text) + behind > width)
        text = print(true);
      return lead + text + (after ? space : "");
    };
    const fitsAt = (text: string, used: number) =>
      !hasBreak(text) && used + columns(text) <= width;
    /** What has to be on the line behind a piece that ends at `used`. */
    const behind = (i: number, used: number) => {
      if (pieces[i].after || i === between.length) return 0;
      const { gap } = between[i];
      const next = print(pieces[i + 1], used + columns(gaps[gap]));
      if (gap === "line" || !fitsAt(gaps[gap] + next, used))
        return gap === "space" ? columns(space) : 0;
      if (isGroup(pieces[i + 1].piece)) return 0;
      const isSpace = !pieces[i + 1].after && between[i + 1]?.gap === "space";
      return columns(gaps[gap] + next) + (isSpace ? columns(space) : 0);
    };
    /**
     * A piece that has room on its line, but not together with what is behind it. Prettier only
     * looks at that for the first group after a line that it breaks for sure.
     */
    const crowded = (i: number, used: number) => {
      const flat = print(pieces[i], used, 0);
      if (!fitsAt(flat, used)) return;
      const end = used + columns(flat);
      const next = behind(i, end);
      return end + next > width
        ? { text: print(pieces[i], used, next), end }
        : undefined;
    };
    let text = "";
    let used = columns(indent);
    let isFirst = false;
    pieces.forEach((piece, i) => {
      const isMeasured = isFirst && isGroup(piece.piece);
      if (isMeasured) isFirst = false;
      const tight = isMeasured ? crowded(i, used) : undefined;
      const printed = tight?.text ?? print(piece, used);
      const fits = !!tight || fitsAt(printed, used);
      text += printed;
      used = hasBreak(printed)
        ? columns(printed.slice(printed.lastIndexOf("\n") + 1))
        : used + columns(printed);
      if (i === between.length) return;
      const { gap, code } = between[i];
      // Prettier decides about the gap as if the piece were on one line.
      const start = (tight?.end ?? used) + columns(gaps[gap]);
      if (gap === "line" && fits) isFirst = true;
      const hasRoom = () =>
        fitsAt(print(pieces[i + 1], start), start) ||
        (isFirst &&
          isGroup(pieces[i + 1].piece) &&
          crowded(i + 1, start) !== undefined);
      if (gap !== "line" && fits && hasRoom()) {
        text += gaps[gap];
        used += columns(gaps[gap]);
      } else {
        text += (code || gap === "space" ? space : "") + newline + indent;
        used = columns(indent);
      }
    });
    return text;
  }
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
    const braces = node.children.filter(
      (c) => ts.isJsxExpression(c) && !(content.kind === "flow" && isSpace(c)),
    );
    const forced =
      hasBreak(open) ||
      attrs > 1 ||
      node.children.some(isElement) ||
      braces.length > 1 ||
      (content.kind === "flow" && content.parts.includes("line"));
    const onLine = (node: ts.JsxChild) => {
      const short = shortOf(node);
      return short === undefined ? node.getText(ast) : `{${short}}`;
    };
    const flat =
      content.kind === "flow"
        ? content.parts
            .map((part) =>
              typeof part === "string"
                ? gaps[part]
                : typeof part.piece === "object"
                  ? onLine(part.piece)
                  : (part.piece ?? ""),
            )
            .join("")
        : content.kind === "mixed"
          ? content.flat
          : content.items.map((i) => onLine(i.node)).join("");
    if (
      !forced &&
      flat !== undefined &&
      !hasBreak(flat) &&
      used + columns(open + flat + close) + after <= width
    )
      return open + flat + close;
    const lines: string[] = [];
    if (content.kind === "flow")
      lines.push(inner + fill(content.parts, inner, visits));
    else if (content.kind === "items")
      for (const { node: child, apart } of content.items) {
        const text = isElement(child)
          ? element(child, inner, columns(inner), 0, visits)
          : braced(child, inner, columns(inner));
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

  /**
   * The arguments of a call in braces that are a function with an element, whose parentheses are at
   * `body`. The function goes on lines of its own if its start has no room behind the name.
   */
  function passing(arrow: ts.ArrowFunction, body: Range) {
    const call = callOf(arrow);
    if (!call) return;
    const braces = range(call.parent).start;
    const { sign: written } = argumentOf(arrow);
    if (!written) return;
    // Names, which can have a type that is a name. They can be on one line or on their own.
    const list = /^([^()]*)\(([\p{L}\p{N}_$:,\s]+)\)\s*=>$/u.exec(written);
    const names = list?.[2].replace(/,\s*$/, "").split(",");
    const named =
      list && names!.every((n) => /^\s*[^\s:]+(: [^\s:]+)?\s*$/.test(n))
        ? { before: list[1], names: names!.map((n) => n.trim()) }
        : undefined;
    const sign = named
      ? `${named.before}(${named.names.join(", ")}) =>`
      : written;
    const { start } = range(arrow);
    const open = call.expression.end;
    if (
      hasBreak(sign) ||
      braces + 1 !== range(call).start ||
      hasBreak(source.slice(braces, open)) ||
      source.slice(open, start).trim() !== "(" ||
      !/^[\s,]*\)$/.test(source.slice(body.end, call.end))
    )
      return;
    const before = beforeOnLine(source, braces) + source.slice(braces, open);
    const indent = indentOf(source, braces);
    const inner = indent + style.step(indent);
    const isBeside = columns(`${before}(${sign} (`) <= width;
    const isShort = columns(`${inner}${sign} (`) <= width;
    // A single object with nothing but names breaks inside of its braces.
    const members = /\(\{([\p{L}\p{N}_$, ]+)\}\) =>$/u.exec(sign);
    // Nothing can break in a name without parentheses, or in empty ones.
    const isFixed = /^[^()]*(\(\))? =>$/.test(sign);
    if (!isBeside && !isShort && !named && !members && !isFixed) return;
    const deeper = isBeside ? inner : inner + style.step(inner);
    /** The start on lines of its own, where the parameters can need theirs as well. */
    const head = () => {
      if (isShort || isFixed) return sign;
      const before = named?.before ?? sign.slice(0, -members![0].length);
      const names = named?.names ?? members![1].trim().split(/ *, */);
      const [open, close] = named
        ? ["(", `${style.last}${newline}${inner}) =>`]
        : ["({", `${style.comma}${newline}${inner}}) =>`];
      const lines = names.join(`,${newline}${deeper}`);
      return `${before}${open}${newline}${deeper}${lines}${close}`;
    };
    return {
      range: { start: open, end: call.end },
      place: [deeper, columns(deeper)] as const,
      around: (text: string) =>
        isBeside
          ? `(${sign} (${newline}${inner}${text}${newline}${indent}))`
          : `(${newline}${inner}${head()} (${newline}${deeper}${text}${newline}${inner})${style.last}${newline}${indent})`,
    };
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
    // A tag with nothing but a string never breaks, but its parentheses do.
    if (
      flat !== undefined &&
      !hasBreak(flat) &&
      columns(before + flat + after) <= width
    )
      return at(region, flat);
    const passed = always ? passing(parent, region) : undefined;
    if (passed) {
      const text = element(node, ...passed.place, 0, visits);
      return at(passed.range, text && passed.around(text));
    }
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
  /** Whether an element is in a text, which decides about its line. */
  const flows = ({ parent }: ts.Node) =>
    isElement(parent) && contentOf(parent).kind === "flow";
  /** The element that has another one in its text or as the whole value of a property. */
  function ownerOf(node: Element): Element | undefined {
    if (flows(node)) return node.parent as Element;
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
    // The tag lays out the value of a property, and a text what is in it.
    for (let owner = node && ownerOf(node); owner; owner = ownerOf(owner))
      chain.push((node = owner));
    const laid = node && lay(node, (n) => chain.includes(n));
    return !!laid && laid.text === source.slice(laid.start, laid.end);
  }

  /**
   * Whether an element is in code whose length decides about the lines of the element around it:
   * in a text, or with nothing next to it.
   */
  function decides(node: Element, at: number) {
    if (!isPair(node)) return false;
    const child = node.children.find((c) => c.pos <= at && at < c.end);
    if (!child || !ts.isJsxExpression(child)) return false;
    const content = contentOf(node);
    return (
      content.kind === "flow" ||
      (content.kind === "items" && content.items.length === 1)
    );
  }

  /** The elements around one that start on the same line, or that it can bring onto one. */
  function around(at: number) {
    const found: number[] = [];
    const line = at - beforeOnLine(source, at).length;
    // How a property breaks depends on the tag that has it.
    let held = false;
    let child: ts.Node | undefined = elements.get(at);
    for (let p = child?.parent; p; child = p, p = p.parent) {
      if (isElement(p)) {
        if (
          held ||
          p.getStart(ast) >= line ||
          decides(p, at) ||
          (isElement(child!) && flows(child))
        )
          found.push(p.getStart(ast));
        held = false;
      }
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
