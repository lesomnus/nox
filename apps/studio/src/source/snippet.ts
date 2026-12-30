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
import { addressProblem } from "./address";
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

const invalid = (why?: string) =>
  new EditError(
    "invalid_snippet",
    why
      ? `This cannot be pasted: ${why}.`
      : "Only Nox components and plain HTML with fixed properties can be pasted.",
  );

/** What any element of HTML may have besides its properties in the catalog. */
const isCommon = (name: string, value: unknown) =>
  /^(?:className|title|role|lang|dir|(?:aria|data)-[a-z\d-]+)$/.test(name) &&
  value !== undefined;
/** How HTML spells what has another name in JSX. */
const spelled: Readonly<Record<string, string>> = {
  class: "className",
  for: "htmlFor",
};

const FIXED = "is not a fixed value";
const OTHER = "is not a property that can come from anywhere";
/** The longest text of a property. Addresses can have pictures in them. */
const LONG = 8192;
const CODE = (tag: string) =>
  `${tag} holds something other than text and elements`;
const generic = ({ tagName, typeArguments }: ts.JsxOpeningLikeElement) =>
  tagName
    .getSourceFile()
    .text.slice(tagName.getStart(), typeArguments!.end + 1);
const notOne = (tag = "A fragment") =>
  `${tag} is neither a component of Nox nor an element that Studio knows`;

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
    /** Why it cannot have this one. */
    problem: (name: string, attr: ts.JsxAttribute) => string | undefined,
  ) {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const seen = new Set<string>();
    const tag = opening.tagName.getText(ast);
    for (const attr of opening.attributes.properties) {
      if (!ts.isJsxAttribute(attr))
        throw invalid(`${tag} takes properties from code`);
      const key = attr.name.getText(ast);
      const why = seen.has(key)
        ? "is there twice"
        : (problem(key, attr) ?? (idle ? undefined : addressIn(key, attr)));
      if (why) throw invalid(`${tag} ${key} ${why}`);
      seen.add(key);
      const value = valueIn(attr);
      if (value && ts.isStringLiteral(value)) verbatim.push(at(value));
    }
  }
  /** What `addressProblem` says about any of the texts in a fixed value. */
  function addressIn(name: string, attr: ts.JsxAttribute) {
    const value = valueIn(attr);
    if (!value || ts.isStringLiteral(value))
      return addressProblem(name, literalOf(attr));
    const visit = (name: string, node: ts.Node): string | undefined => {
      if (ts.isPropertyAssignment(node)) {
        const key = ts.isComputedPropertyName(node.name) ? "" : node.name.text;
        const why = visit(key, node.initializer);
        return why && `${key} ${why}`;
      }
      if (ts.isExpression(node)) {
        const text = scalar(node);
        if (text !== undefined) return addressProblem(name, text);
      }
      return ts.forEachChild(node, (child) => visit(name, child));
    };
    return visit(name, value);
  }
  /** An `input` or `textarea`, which keeps its name. */
  function checkControl(
    node: ts.JsxElement | ts.JsxSelfClosingElement,
    tag: string,
    parent: ComponentName,
  ) {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    if (opening.typeArguments) throw invalid(notOne(generic(opening)));
    if (parent !== "FormField")
      throw invalid(`${tag} is in ${parent} and not in FormField`);
    if (ts.isJsxElement(node) && node.children.length)
      throw invalid(`${tag} holds nothing`);
    attributesOf(node, (name, attr) => {
      const value = literalOf(attr);
      if (value === undefined) return FIXED;
      return controlTakes(tag, name, value) ? undefined : OTHER;
    });
  }
  /** An element of HTML that can also be inserted, with all that is in it. */
  function checkHtml(
    node: ts.JsxElement | ts.JsxSelfClosingElement,
    tag: string,
  ) {
    const info = htmlInfo(tag);
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    if (opening.typeArguments) throw invalid(notOne(generic(opening)));
    if (Object.hasOwn(components, tag))
      throw invalid(`${tag} is in an element of HTML, which only takes others`);
    if (!info) throw invalid(notOne(tag));
    attributesOf(node, (name, attr) => {
      if (name in spelled) return `is called ${spelled[name]} here`;
      const { initializer } = attr;
      if (name === "style") {
        const value = valueIn(attr);
        const isFixed =
          !!value &&
          ts.isObjectLiteralExpression(value) &&
          value.properties.every(
            (p) =>
              ts.isPropertyAssignment(p) &&
              (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
              ["string", "number"].includes(typeof scalar(p.initializer)),
          );
        return isFixed ? undefined : FIXED;
      }
      const value = literalOf(attr);
      if (value === undefined) return FIXED;
      if (typeof value === "string" && value.length > LONG)
        return "is too long";
      const spec = Object.hasOwn(info.props, name)
        ? info.props[name]
        : undefined;
      const fits = spec
        ? valid(spec, value)
        : isCommon(name, value) ||
          (controls.includes(tag) && controlTakes(tag, name, value));
      if (fits) return;
      return spec && initializer ? "has a value that it cannot have" : OTHER;
    });
    const children = ts.isJsxElement(node) ? node.children : [];
    for (const child of children) {
      if (!info.container && !info.text) throw invalid(`${tag} holds nothing`);
      if (ts.isJsxText(child)) {
        if (child.text.trim() && !info.text)
          throw invalid(`${tag} holds no text`);
      } else if (!isElement(child)) {
        const expression = ts.isJsxExpression(child)
          ? child.expression
          : undefined;
        const value = scalar(expression);
        if (value === undefined || typeof value === "boolean")
          throw invalid(CODE(tag));
        if (!info.text) throw invalid(`${tag} holds no text`);
        if (ts.isStringLiteral(expression!)) verbatim.push(at(expression));
      }
    }
    for (const child of children)
      if (isElement(child)) {
        if (ts.isJsxFragment(child)) throw invalid(notOne());
        checkHtml(child, tagOf(child));
      }
  }
  const tagOf = (node: ts.JsxElement | ts.JsxSelfClosingElement) => {
    const { tagName } = ts.isJsxElement(node) ? node.openingElement : node;
    return ts.isIdentifier(tagName) ? tagName.text : tagName.getText(ast);
  };
  function check(
    node: ts.JsxElement | ts.JsxSelfClosingElement,
  ): ComponentName {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const { tagName, typeArguments } = opening;
    if (typeArguments) throw invalid(notOne(generic(opening)));
    const name = tagName.getText(ast) as ComponentName;
    if (!ts.isIdentifier(tagName) || !Object.hasOwn(components, name))
      throw invalid(notOne(name));
    names.add(name);
    tags.push({ ...at(tagName), name });
    const { props, bindings = {} } = components[name];
    attributesOf(node, (key, attr) => {
      const spec = Object.hasOwn(props, key) ? props[key] : undefined;
      const value = valueIn(attr);
      if (idle && infoOf(name)?.slots[key] && value && isElement(value))
        return !ts.isJsxFragment(value) &&
          !nestingProblem(check(value), [name], key)
          ? undefined
          : OTHER;
      if (key === "style" && value && isStarterStyle(value)) return;
      if (idle && value && (key === "style" || (!spec && key in bindings)))
        return isData(value) ? undefined : FIXED;
      if (!spec) {
        const isStub =
          idle &&
          (key.startsWith("on") ||
            Object.hasOwn(components[name].events ?? {}, key)) &&
          value?.getText(ast) === "() => {}";
        if (isStub) return;
        return !value || isData(value) ? OTHER : FIXED;
      }
      if (isStructured(spec, value))
        return partsOf(spec, value).some(hasLock) ? FIXED : undefined;
      const literal = literalOf(attr);
      if (literal === undefined) return FIXED;
      return valid(spec, literal)
        ? undefined
        : "has a value that it cannot have";
    });
    if (!ts.isJsxElement(node)) return name;
    for (const child of node.children) {
      if (ts.isJsxText(child)) {
        if (child.text.trim() && !holdsText(name))
          throw invalid(`${name} holds no text`);
      } else if (!isElement(child)) {
        const value = ts.isJsxExpression(child)
          ? scalar(child.expression)
          : undefined;
        if (value === undefined || typeof value === "boolean")
          throw invalid(CODE(name));
        if (!holdsText(name)) throw invalid(`${name} holds no text`);
        const { expression } = child as ts.JsxExpression;
        if (ts.isStringLiteral(expression!)) verbatim.push(at(expression));
      }
    }
    for (const child of node.children) {
      if (!isElement(child)) continue;
      if (ts.isJsxFragment(child)) throw invalid(notOne());
      const tag = tagOf(child);
      if (controls.includes(tag)) {
        checkControl(child, tag, name);
        continue;
      }
      if (htmlInfo(tag))
        throw invalid(`${tag} is in ${name}, which only takes components`);
      const inner = check(child);
      if (!containers.includes(name) || !available(name).includes(inner))
        throw invalid(`${inner} does not belong in ${name}`);
    }
    tags.push({ ...at(node.closingElement.tagName), name });
    return name;
  }
  const textAt = (
    node: ts.JsxElement | ts.JsxSelfClosingElement,
    name: string,
  ) => {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const attr = opening.attributes.properties.find(
      (a): a is ts.JsxAttribute =>
        ts.isJsxAttribute(a) && a.name.getText(ast) === name,
    );
    const value = attr && literalOf(attr);
    return typeof value === "string" && value ? value : undefined;
  };
  /** Whether a label anywhere in the snippet names it. */
  function isLabelled(control: ts.JsxElement | ts.JsxSelfClosingElement) {
    const id = textAt(control, "id");
    const names = (node: ts.Node): boolean =>
      (isElement(node) &&
        !ts.isJsxFragment(node) &&
        tagOf(node) === "label" &&
        textAt(node, "htmlFor") === id) ||
      !!ts.forEachChild(node, names);
    return id !== undefined && names(outer!);
  }
  const roots = outer.children.flatMap((child) => {
    if (isElement(child)) {
      if (ts.isJsxFragment(child)) throw invalid(notOne());
      const tag = tagOf(child);
      // A field without its label is not worth much.
      if (controls.includes(tag) && !isLabelled(child))
        throw invalid(`${tag} has no label around it`);
      if (!htmlInfo(tag)) return [check(child)];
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
