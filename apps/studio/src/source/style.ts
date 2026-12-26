import ts from "typescript";
import { stepOf, unitOf, type Change, type Range } from "./layout";
import { wide } from "./wide";

/** The settings of Prettier that decide about what an edit writes, under their own names. */
export type Format = {
  printWidth?: number;
  tabWidth?: number;
  useTabs?: boolean;
  semi?: boolean;
  singleQuote?: boolean;
  jsxSingleQuote?: boolean;
  trailingComma?: "all" | "es5" | "none";
  bracketSpacing?: boolean;
  bracketSameLine?: boolean;
  singleAttributePerLine?: boolean;
  arrowParens?: "always" | "avoid";
  objectWrap?: "preserve" | "collapse";
  quoteProps?: "as-needed" | "consistent" | "preserve";
};

/** How new code is written. What the project does not say follows the code around it. */
export class Style {
  readonly width: number;
  /** What a tab counts as. */
  private readonly tab: number;
  /** One more level of indentation. */
  private readonly unit?: string;
  /** After the last item of a list with lines of its own. */
  readonly comma: string;
  /** The same after the last argument of a call. */
  readonly last: string;
  /** Inside the braces of an object. */
  readonly pad: string;
  /** Whether statements end with a semicolon. */
  readonly semi?: boolean;
  readonly sameLine: boolean;
  readonly single: boolean;
  /** Whether an object stays on lines of its own after its brace is on one. */
  readonly keepsBreaks: boolean;
  private readonly quote?: string;
  private readonly jsxQuote?: string;
  private readonly parens: Format["arrowParens"];
  private readonly names: Format["quoteProps"];

  constructor(format: Format = {}) {
    const { useTabs, tabWidth, singleQuote, jsxSingleQuote } = format;
    this.width = format.printWidth ?? 80;
    this.tab = tabWidth ?? 2;
    if (useTabs) this.unit = "\t";
    else if (useTabs === false || tabWidth !== undefined)
      this.unit = " ".repeat(this.tab);
    this.comma = format.trailingComma === "none" ? "" : ",";
    this.last = (format.trailingComma ?? "all") === "all" ? "," : "";
    this.pad = format.bracketSpacing === false ? "" : " ";
    this.semi = format.semi;
    this.sameLine = !!format.bracketSameLine;
    this.single = !!format.singleAttributePerLine;
    this.keepsBreaks = format.objectWrap !== "collapse";
    this.parens = format.arrowParens;
    this.names = format.quoteProps;
    if (singleQuote !== undefined) this.quote = singleQuote ? "'" : '"';
    if (jsxSingleQuote !== undefined)
      this.jsxQuote = jsxSingleQuote ? "'" : '"';
  }

  /** A string in code. */
  quoted = (text: string) => `${this.quote ?? '"'}${text}${this.quote ?? '"'}`;
  step = (indent: string) => this.unit ?? stepOf(indent);
  /** The same, where the outermost line does not tell how the file indents. */
  deeper = (indent: string, source: string) =>
    this.unit ?? (indent ? stepOf(indent) : unitOf(source));
  /** Columns, the way Prettier counts them. */
  columns = (text: string) => {
    let count = 0;
    for (const char of text)
      count += char === "\t" ? this.tab : wide(char.codePointAt(0)!) ? 2 : 1;
    return count;
  };

  /** What has to change in what an edit wrote for it to have the quotes and braces of the project. */
  restyle(ast: ts.SourceFile, written: readonly Range[]): Change[] {
    const changes: Change[] = [];
    const isNew = (start: number, end: number) =>
      written.some((r) => r.start <= start && end <= r.end);
    const { quote, jsxQuote, pad, parens } = this;
    /** The names of members that get their quotes from the setting for them. */
    const named = new Set<ts.Node>();
    const squeeze = (start: number, end: number) => {
      if (/^[ \t]+$/.test(ast.text.slice(start, end)))
        changes.push({ start, end, text: "" });
    };
    const visit = (node: ts.Node) => {
      // Most of a file is older.
      if (!written.some((r) => node.pos < r.end && r.start < node.end)) return;
      const start = node.getStart(ast);
      if (ts.isObjectLiteralExpression(node))
        for (const { name, text } of this.renamed(ast, node, isNew, written)) {
          named.add(name);
          const range = { start: name.getStart(ast), end: name.end };
          changes.push({ ...range, text });
        }
      if (
        parens &&
        ts.isArrowFunction(node) &&
        isNew(start, node.equalsGreaterThanToken.end)
      ) {
        const change = parenthesized(ast, node, parens);
        if (change) changes.push(change);
      }
      if (
        ts.isStringLiteral(node) &&
        !named.has(node) &&
        isNew(start, node.end)
      ) {
        const old = node.getText(ast);
        const text = ts.isJsxAttribute(node.parent)
          ? jsxQuote && requoteAttribute(old, jsxQuote)
          : quote && requote(old, quote);
        if (text && text !== old) changes.push({ start, end: node.end, text });
      }
      const items = ts.isObjectLiteralExpression(node)
        ? node.properties
        : ts.isNamedImports(node)
          ? node.elements
          : [];
      if (!pad && items.length && isNew(start, node.end)) {
        squeeze(start + 1, items[0].getStart(ast));
        squeeze(items.at(-1)!.end, node.end - 1);
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
    return changes;
  }

  /** The names in an object that an edit wrote in, as far as they get or lose quotes. */
  private renamed(
    ast: ts.SourceFile,
    node: ts.ObjectLiteralExpression,
    isNew: (start: number, end: number) => boolean,
    written: readonly Range[],
  ): { name: ts.Node; text: string }[] {
    if (!this.names || this.names === "preserve") return [];
    const start = node.getStart(ast);
    if (!written.some((r) => start < r.end && r.start < node.end)) return [];
    const members = node.properties.flatMap((member) => {
      const { name } = member;
      if (!name || ts.isShorthandPropertyAssignment(member)) return [];
      if (!ts.isIdentifier(name) && !ts.isStringLiteral(name)) return [];
      const text = name.getText(ast);
      const plain = ts.isStringLiteral(name) ? text.slice(1, -1) : text;
      const isQuoted = ts.isStringLiteral(name);
      return [
        {
          ...{ name, text, plain, isQuoted },
          needs: isQuoted && !isPlainName.test(plain),
          fresh: isNew(name.getStart(ast), name.end),
        },
      ];
    });
    const bare = (all: typeof members) =>
      all.flatMap(({ name, plain, isQuoted, needs }) =>
        isQuoted && !needs ? [{ name, text: plain }] : [],
      );
    if (this.names === "as-needed") return bare(members.filter((m) => m.fresh));
    const old = members.filter((m) => !m.fresh);
    const isMixed = old.some((m) => m.isQuoted) && old.some((m) => !m.isQuoted);
    // Nobody formats this file.
    if (isMixed) return [];
    if (!members.some((m) => m.needs)) return bare(members);
    return members.flatMap(({ name, text, isQuoted }) =>
      isQuoted ? [] : [{ name, text: this.quoted(text) }],
    );
  }
}

const isPlainName = /^[A-Za-z_$][\w$]*$/;
/** Puts parentheses around the only parameter of a function, or takes them away. */
function parenthesized(
  ast: ts.SourceFile,
  node: ts.ArrowFunction,
  wanted: "always" | "avoid",
): Change | undefined {
  const [only, ...others] = node.parameters;
  if (!only || others.length || node.typeParameters || node.type) return;
  const { name } = only;
  if (!ts.isIdentifier(name) || only.getText(ast) !== name.text) return;
  const start = only.getStart(ast);
  const arrow = node.equalsGreaterThanToken.getStart(ast);
  const [, open] =
    /^(?:async[ \t]+)?(\(?)[ \t]*$/.exec(
      ast.text.slice(node.getStart(ast), start),
    ) ?? [];
  const [, close] =
    /^[ \t]*,?[ \t]*(\)?)[ \t]*$/.exec(ast.text.slice(only.end, arrow)) ?? [];
  // A comment keeps its place.
  if (open === undefined || close === undefined || !open !== !close) return;
  if (!open === (wanted === "avoid")) return;
  const before = open ? ast.text.slice(0, start).lastIndexOf("(") : start;
  return {
    start: before,
    end: arrow,
    text: open ? `${name.text} ` : `(${name.text}) `,
  };
}

const count = (text: string, quote: string) => text.split(quote).length - 1;
/** The quotes that Prettier picks: the usual ones, unless the others need fewer escapes. */
export const quoteFor = (text: string, usual: string) => {
  const other = usual === '"' ? "'" : '"';
  return count(text, usual) > count(text, other) ? other : usual;
};
function requote(literal: string, usual: string) {
  const raw = literal.slice(1, -1);
  const quote = quoteFor(raw, usual);
  if (literal[0] === quote) return literal;
  const text = raw.replace(/\\([^])|["']/g, (found, escaped) =>
    found === quote
      ? "\\" + quote
      : escaped === '"' || escaped === "'"
        ? escaped === quote
          ? found
          : escaped
        : found,
  );
  return quote + text + quote;
}
function requoteAttribute(literal: string, usual: string) {
  const text = literal
    .slice(1, -1)
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'");
  const quote = quoteFor(text, usual);
  const escaped = quote === '"' ? "&quot;" : "&apos;";
  return quote + text.replaceAll(quote, escaped) + quote;
}
