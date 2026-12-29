import ts from "typescript";
import {
  available,
  components,
  containers,
  holdsText,
  htmlInfo,
  infoOf,
  nestingProblem,
  palette,
  type ComponentName,
} from "../../../../tooling/catalog";
import { literalOf } from "./attribute";
import { EditError } from "./error";
import { applyChanges, isElement, type Change } from "./layout";
import { hasLock, isStructured, partsOf, scalar } from "./literal";
import { illFormed, valid } from "./value";

/** Bounds that keep a pasted snippet from exhausting the stack of a parser. */
const LENGTH = 64 * 1024;
const TAGS = 400;

/** What a native text control may have. A field without its control would be of no use. */
const controls = ["input", "textarea"];
const controlTypes = [
  "date",
  "email",
  "number",
  "password",
  "search",
  "tel",
  "text",
  "time",
  "url",
];
function controlTakes(tag: string, name: string, value: unknown) {
  switch (name) {
    case "type":
      return tag === "input" && controlTypes.includes(value as string);
    case "required":
    case "disabled":
      return typeof value === "boolean";
    case "rows":
      return tag === "textarea" && Number.isInteger(value) && Number(value) > 0;
    case "name":
    case "placeholder":
    case "aria-label":
      return typeof value === "string" && value.length <= 512;
  }
  return false;
}

/** Lists and objects of nothing but fixed values. */
const isData = (value: ts.Expression): boolean =>
  ts.isObjectLiteralExpression(value)
    ? value.properties.every(
        (p) => ts.isPropertyAssignment(p) && isData(p.initializer),
      )
    : ts.isArrayLiteralExpression(value)
      ? value.elements.every(isData)
      : scalar(value) !== undefined;

const compact = (code: string) => code.replace(/\s/g, "").replaceAll("'", '"');
/**
 * Whether an arrangement begins with this `style`. A copy of it can be pasted then, although a
 * component takes no other one.
 */
const isStarterStyle = (value: ts.Expression) =>
  palette.some(({ starter = "" }) =>
    compact(starter).includes(`style={${compact(value.getText())}}`),
  );

const invalid = () =>
  new EditError(
    "invalid_snippet",
    "Only Nox components and plain HTML with fixed properties can be pasted.",
  );

/** What any element of HTML may have. Nothing here can load something or run. */
const words = ["className", "title", "aria-label"];
/** The value of a style that cannot name an address, not even with an escape. */
const isStyle = (value: unknown) =>
  typeof value === "number" ||
  (typeof value === "string" &&
    /^[\w #%.,()+*/\t\n\f\r-]{0,256}$/.test(value) &&
    !/url|image|src/i.test(value));

export type Snippet = {
  /** The outermost components and tags of HTML in order. */
  roots: string[];
  /** Every component once, in the order it first appears. */
  names: ComponentName[];
  /** The text with this file's name for each component, indented for its place. */
  print(
    tags: ReadonlyMap<ComponentName, string>,
    indent: string,
    newline: string,
  ): string;
};

/**
 * Elements copied from any screen. Components go by their catalog names, and nothing but literal
 * values the catalog allows gets through, so pasting never brings code into the file. Elements of
 * HTML can only have others of HTML in them.
 */
export function readSnippet(
  given: string,
  /**
   * What the catalog begins with can have handlers for the app to replace, a fixed style, and an
   * element as the value of a property.
   */
  idle = false,
): Snippet {
  const text = given.trim();
  if (
    given.length > LENGTH ||
    illFormed.test(given) ||
    text.split("<").length - 1 > TAGS
  )
    throw invalid();
  const prefix = "(<>";
  const ast = ts.createSourceFile(
    "snippet.tsx",
    `${prefix}${text}</>)`,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const [statement, ...rest] = ast.statements;
  const outer =
    statement &&
    ts.isExpressionStatement(statement) &&
    ts.isParenthesizedExpression(statement.expression)
      ? statement.expression.expression
      : undefined;
  if (
    (ast as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics
      .length ||
    rest.length ||
    !outer ||
    !ts.isJsxFragment(outer)
  )
    throw invalid();

  const names = new Set<ComponentName>();
  const tags: { start: number; end: number; name: ComponentName }[] = [];
  const verbatim: { start: number; end: number }[] = [];
  const at = (node: ts.Node) => ({
    start: node.getStart(ast) - prefix.length,
    end: node.end - prefix.length,
  });
  const valueIn = ({ initializer }: ts.JsxAttribute) =>
    initializer && ts.isJsxExpression(initializer)
      ? initializer.expression
      : initializer;
  function attributesOf(
    node: ts.JsxElement | ts.JsxSelfClosingElement,
    takes: (name: string, attr: ts.JsxAttribute) => boolean,
  ) {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const seen = new Set<string>();
    for (const attr of opening.attributes.properties) {
      if (!ts.isJsxAttribute(attr)) throw invalid();
      const key = attr.name.getText(ast);
      if (seen.has(key) || !takes(key, attr)) throw invalid();
      seen.add(key);
      const value = valueIn(attr);
      if (value && ts.isStringLiteral(value)) verbatim.push(at(value));
    }
  }
  /** An `input` or `textarea`, which keeps its name. */
  function checkControl(
    node: ts.JsxElement | ts.JsxSelfClosingElement,
    tag: string,
    parent: ComponentName,
  ) {
    const { typeArguments } = ts.isJsxElement(node)
      ? node.openingElement
      : node;
    if (parent !== "FormField" || typeArguments) throw invalid();
    if (ts.isJsxElement(node) && node.children.length) throw invalid();
    attributesOf(node, (name, attr) =>
      controlTakes(tag, name, literalOf(attr)),
    );
  }
  /** An element of HTML that can also be inserted, with all that is in it. */
  function checkHtml(
    node: ts.JsxElement | ts.JsxSelfClosingElement,
    tag: string,
  ) {
    const info = htmlInfo(tag);
    const { typeArguments } = ts.isJsxElement(node)
      ? node.openingElement
      : node;
    if (!info?.template || typeArguments) throw invalid();
    attributesOf(node, (name, attr) => {
      if (name === "style") {
        const value = valueIn(attr);
        return (
          !!value &&
          ts.isObjectLiteralExpression(value) &&
          value.properties.every(
            (p) =>
              ts.isPropertyAssignment(p) &&
              (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
              isStyle(scalar(p.initializer)),
          )
        );
      }
      const value = literalOf(attr);
      if (words.includes(name))
        return typeof value === "string" && value.length <= 512;
      if (tag === "button" && name === "type")
        return ["button", "submit", "reset"].includes(value as string);
      return controls.includes(tag) && controlTakes(tag, name, value);
    });
    for (const child of ts.isJsxElement(node) ? node.children : []) {
      if (!info.container && !info.text) throw invalid();
      if (ts.isJsxText(child)) {
        if (child.text.trim() && !info.text) throw invalid();
      } else if (isElement(child) && !ts.isJsxFragment(child)) {
        checkHtml(child, tagOf(child));
      } else {
        const expression = ts.isJsxExpression(child)
          ? child.expression
          : undefined;
        const value = scalar(expression);
        if (!info.text || value === undefined || typeof value === "boolean")
          throw invalid();
        if (ts.isStringLiteral(expression!)) verbatim.push(at(expression));
      }
    }
  }
  const tagOf = (node: ts.JsxElement | ts.JsxSelfClosingElement) => {
    const { tagName } = ts.isJsxElement(node) ? node.openingElement : node;
    return ts.isIdentifier(tagName) ? tagName.text : "";
  };
  function check(
    node: ts.JsxElement | ts.JsxSelfClosingElement,
  ): ComponentName {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const { tagName, typeArguments } = opening;
    if (!ts.isIdentifier(tagName) || typeArguments) throw invalid();
    const name = tagName.text as ComponentName;
    if (!Object.hasOwn(components, name)) throw invalid();
    names.add(name);
    tags.push({ ...at(tagName), name });
    const { props, bindings = {} } = components[name];
    attributesOf(node, (key, attr) => {
      const spec = Object.hasOwn(props, key) ? props[key] : undefined;
      const value = valueIn(attr);
      if (idle && infoOf(name)?.slots[key] && value && isElement(value))
        return (
          !ts.isJsxFragment(value) && !nestingProblem(check(value), [name], key)
        );
      if (key === "style" && value && isStarterStyle(value)) return true;
      if (idle && value && (key === "style" || (!spec && key in bindings)))
        return isData(value);
      if (!spec)
        return (
          idle &&
          (key.startsWith("on") ||
            Object.hasOwn(components[name].events ?? {}, key)) &&
          value?.getText(ast) === "() => {}"
        );
      return isStructured(spec, value)
        ? !partsOf(spec, value).some(hasLock)
        : valid(spec, literalOf(attr));
    });
    if (!ts.isJsxElement(node)) return name;
    for (const child of node.children) {
      if (ts.isJsxFragment(child)) throw invalid();
      if (isElement(child)) {
        const tag = tagOf(child);
        if (controls.includes(tag)) {
          checkControl(child, tag, name);
          continue;
        }
        const inner = check(child);
        if (!containers.includes(name) || !available(name).includes(inner))
          throw invalid();
      } else if (ts.isJsxText(child)) {
        if (child.text.trim() && !holdsText(name)) throw invalid();
      } else {
        const value = ts.isJsxExpression(child)
          ? scalar(child.expression)
          : undefined;
        if (value === undefined || typeof value === "boolean") throw invalid();
        if (!holdsText(name)) throw invalid();
        const { expression } = child as ts.JsxExpression;
        if (ts.isStringLiteral(expression!)) verbatim.push(at(expression));
      }
    }
    tags.push({ ...at(node.closingElement.tagName), name });
    return name;
  }
  const roots = outer.children.flatMap((child) => {
    if (isElement(child) && !ts.isJsxFragment(child)) {
      const tag = tagOf(child);
      // A field without its label is not worth much.
      if (!htmlInfo(tag) || controls.includes(tag)) return [check(child)];
      checkHtml(child, tag);
      return [tag];
    }
    if (ts.isJsxText(child) && !child.text.trim()) return [];
    throw invalid();
  });
  if (!roots.length) throw invalid();

  return {
    roots,
    names: [...names],
    print(local, indent, newline) {
      const changes: Change[] = tags.map(({ start, end, name }) => ({
        start,
        end,
        text: local.get(name)!,
      }));
      const breaks: { start: number; line: number; blanks: number }[] = [];
      for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) {
        if (verbatim.some((r) => r.start <= i && i < r.end)) continue;
        breaks.push({
          start: text[i - 1] === "\r" ? i - 1 : i,
          line: i + 1,
          blanks: /^[ \t]*/.exec(text.slice(i + 1))![0].length,
        });
      }
      const isBlank = (line: number) => {
        const end = text.indexOf("\n", line);
        return !text.slice(line, end < 0 ? text.length : end).trim();
      };
      // What the whole snippet was indented by where it comes from.
      const base = Math.min(
        ...breaks.filter((b) => !isBlank(b.line)).map((b) => b.blanks),
      );
      for (const { start, line, blanks } of breaks) {
        const empty = isBlank(line);
        changes.push({
          start,
          end: line + (empty ? blanks : base),
          text: newline + (empty ? "" : indent),
        });
      }
      return applyChanges(text, changes).source;
    },
  };
}
