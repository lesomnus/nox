import { parseAst } from "vite";
import { sheetImports } from "../src/source/sheet-names";
import { compile } from "./compile";
import { partsOf, type Node } from "./traces";

/** What a file does with the classes of a CSS Module that it imports. */
export type SheetNames = {
  /** The module as the file names it. */
  module: string;
  /** How many elements name a class. One that names it twice counts once. */
  elements: Map<string, number>;
  /** Classes that code beside the elements names, so nobody can tell how many get them. */
  code: Set<string>;
  /** Whether code can choose any class, such as `styles[size]`, or passes all of them on. */
  any: boolean;
};
/** Where a file names classes. */
export type ClassNames = {
  sheets: SheetNames[];
  /** The same for texts, which can be classes of plain CSS. */
  elements: Map<string, number>;
  code: Set<string>;
  /** Names that code puts together, such as `card-${size}`. */
  parts: { text: string; place: "start" | "end" | "inside" }[];
};
/** Whether a name can be cut here, as in `card-|lg` and `card|Large`. */
const isSeam = (name: string, at: number) =>
  /[-_]/.test(name[at - 1] ?? "") || /[-_A-Z0-9]/.test(name[at] ?? "");
/** Whether code can put a class together. */
export const composes = ({ parts }: ClassNames, name: string) =>
  parts.some(({ text, place }) =>
    place === "start"
      ? name.startsWith(text) && isSeam(name, text.length)
      : place === "end"
        ? name.endsWith(text) && isSeam(name, name.length - text.length)
        : /\w/.test(text) && name.slice(1, -1).includes(text),
  );

const add = (counts: Map<string, number>, names: Iterable<string>) => {
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
};
const words = (text: string) => text.split(/\s+/).filter(Boolean);
const isModule = (name: unknown): name is string =>
  typeof name === "string" && /\.module\.css$/.test(name);

/** The classes that a file names. It can be any code of the app, or a page of HTML. */
export async function classNamesIn(
  source: string,
  file: string,
): Promise<ClassNames> {
  if (/\.(html|mdx)$/.test(file)) return inTags(source);
  let program: Node;
  try {
    // A `.js` file can have elements as well.
    const name = file.replace(/\.[cm]?js$/, ".jsx");
    const { code } = await compile(source, name);
    program = parseAst(code) as unknown as Node;
  } catch {
    // It has a syntax error or needs a plugin. Then it may do anything with what it names.
    const found = inTags("");
    for (const [, module] of sheetImports(source))
      found.sheets.push({ ...none(module), any: true });
    for (const word of source.match(/[\w-]+/g) ?? []) found.code.add(word);
    return found;
  }
  return new Reader().read(program);
}
const none = (module: string): SheetNames => ({
  ...{ module, any: false },
  ...{ elements: new Map(), code: new Set() },
});
function inTags(source: string): ClassNames {
  const elements = new Map<string, number>();
  for (const [, , text] of source.matchAll(
    /\sclass(?:Name)?\s*=\s*(["'])(.*?)\1/gs,
  ))
    add(elements, new Set(words(text)));
  return { sheets: [], elements, code: new Set(), parts: [] };
}

/** What one element names. */
type Named = { words: Set<string>; classes: Map<SheetNames, Set<string>> };
/**
 * What a text can be: a class of the element that it is in, something else that can become a class,
 * or neither.
 */
type Kind = "class" | "code" | "other";

const FUNCTION = /Function(Expression|Declaration)$/;
const COMPARES = /^([=!]==?|[<>]=?|in|instanceof)$/;
/** They take objects whose keys are classes. */
const JOINS = /^(clsx|cx|cn|classnames|twMerge|twJoin|cva|tv)$/i;
const nameOf = ({ key, computed }: Node): string | undefined =>
  key?.type === "Literal"
    ? String(key.value)
    : computed
      ? textOf(key)
      : key?.name;
/** A text that has no code in it. */
const textOf = (node: Node | undefined): string | undefined =>
  node?.type === "Literal" && typeof node.value === "string"
    ? node.value
    : node?.type === "TemplateLiteral" && !node.expressions.length
      ? node.quasis[0].value.cooked
      : undefined;

class Reader {
  private found: ClassNames = {
    ...{ sheets: [], parts: [] },
    ...{ elements: new Map(), code: new Set() },
  };
  /** The names that stand for a style sheet, and those for one of its classes. */
  private sheets = new Map<string, SheetNames>();
  private classes = new Map<string, { sheet: SheetNames; name: string }>();
  /** What else is imported, and from where. */
  private modules = new Map<string, string>();
  /** The functions that make an element. */
  private makers = new Set(["createElement", "cloneElement"]);

  read(program: Node): ClassNames {
    for (const node of program.body as Node[])
      if (node.type === "ImportDeclaration") this.import(node);
    this.walk(program, undefined, "code");
    return this.found;
  }

  private sheet(module: string) {
    const known = this.found.sheets.find((s) => s.module === module);
    if (known) return known;
    const sheet = none(module);
    this.found.sheets.push(sheet);
    return sheet;
  }
  private import({ source, specifiers }: Node) {
    const from = String(source.value);
    for (const { type, local, imported } of specifiers as Node[]) {
      const name = imported?.name ?? imported?.value;
      if (!isModule(from)) {
        this.modules.set(local.name, from);
        const isRuntime = /^react\/jsx-(dev-)?runtime$/.test(from);
        if (isRuntime && /^jsx/.test(name)) this.makers.add(local.name);
      } else if (type === "ImportSpecifier" && name !== "default")
        this.classes.set(local.name, { sheet: this.sheet(from), name });
      else this.sheets.set(local.name, this.sheet(from));
    }
  }

  /** The style sheet that an expression stands for. */
  private sheetOf(node: Node | null | undefined): SheetNames | undefined {
    if (node?.type === "Identifier") return this.sheets.get(node.name);
  }
  private name(sheet: SheetNames, name: string, element: Named | undefined) {
    if (!element) return void sheet.code.add(name);
    const names = element.classes.get(sheet) ?? new Set();
    element.classes.set(sheet, names.add(name));
  }
  private text(text: string, element: Named | undefined, kind: Kind) {
    if (kind === "other") return;
    const names = kind === "class" ? element!.words : this.found.code;
    for (const word of words(text)) names.add(word);
  }
  /** Texts with code between them. A name that touches code is only a part. */
  private joined(
    parts: readonly (string | Node)[],
    element: Named | undefined,
    kind: Kind,
  ) {
    parts.forEach((part, i) => {
      if (typeof part !== "string") return this.walk(part, element, kind);
      if (kind === "other") return;
      const all = words(part);
      if (!all.length) return;
      const ends = i < parts.length - 1 && !/\s$/.test(part);
      const starts = i > 0 && !/^\s/.test(part);
      const whole = all.slice(
        starts ? 1 : 0,
        ends ? all.length - 1 : undefined,
      );
      const found = this.found.parts;
      if (starts && ends && all.length === 1)
        found.push({ text: all[0], place: "inside" });
      else {
        if (starts) found.push({ text: all[0], place: "end" });
        if (ends) found.push({ text: all.at(-1)!, place: "start" });
      }
      this.text(whole.join(" "), element, kind);
    });
  }

  private walk(
    node: Node,
    element: Named | undefined,
    kind: Kind,
    keys = false,
  ): void {
    const on = (part: Node | null | undefined, as = kind) => {
      if (part) this.walk(part, element, as);
    };
    // What it does later has nothing to do with where it is.
    if (kind === "other" && FUNCTION.test(node.type)) kind = "code";
    switch (node.type) {
      case "ImportDeclaration":
        return;
      case "ExportAllDeclaration":
      case "ExportNamedDeclaration":
        if (isModule(node.source?.value))
          this.sheet(node.source.value).any = true;
        if (node.source) return;
        on(node.declaration);
        for (const { local } of node.specifiers ?? []) on(local);
        return;
      case "ImportExpression":
        if (isModule(textOf(node.source)))
          this.sheet(textOf(node.source)!).any = true;
        return;
      case "ExpressionStatement":
        if (node.directive !== undefined) return;
        break;
      case "SwitchCase":
        if (textOf(node.test) === undefined) on(node.test);
        return node.consequent.forEach((c: Node) => on(c));
      case "Identifier": {
        const sheet = this.sheetOf(node);
        if (sheet) sheet.any = true;
        const one = this.classes.get(node.name);
        if (one) this.name(one.sheet, one.name, element);
        return;
      }
      case "Literal":
        if (typeof node.value === "string")
          this.text(node.value, element, kind);
        return;
      case "TemplateLiteral":
        return this.joined(
          node.quasis.flatMap((q: Node, i: number) => [
            q.value.cooked ?? "",
            ...(node.expressions[i] ? [node.expressions[i]] : []),
          ]),
          element,
          kind,
        );
      case "BinaryExpression": {
        const { operator, left, right } = node;
        if (operator === "+")
          return this.joined(
            operands(node).map((o) => textOf(o) ?? o),
            element,
            kind,
          );
        if (!COMPARES.test(operator)) break;
        for (const side of [left, right])
          if (textOf(side) === undefined) on(side);
        return;
      }
      case "Property":
        if (keys && nameOf(node) !== undefined)
          this.text(nameOf(node)!, element, kind);
        if (node.computed && textOf(node.key) === undefined) on(node.key);
        return on(node.value);
      case "VariableDeclarator": {
        const sheet = this.sheetOf(node.init);
        if (!sheet || node.id.type !== "ObjectPattern") break;
        for (const part of node.id.properties as Node[]) {
          const name = part.type === "Property" ? nameOf(part) : undefined;
          if (name === undefined) sheet.any = true;
          else sheet.code.add(name);
        }
        return;
      }
      case "MemberExpression": {
        const { object, property, computed } = node;
        const sheet = this.sheetOf(object);
        const name = computed ? textOf(property) : property.name;
        if (sheet && name !== undefined) this.name(sheet, name, element);
        else if (sheet) sheet.any = true;
        // The keys of what it looks something up in are no classes.
        else on(object);
        if (computed && name === undefined) on(property, "other");
        return;
      }
      case "CallExpression": {
        const { callee, arguments: args } = node;
        const called = callee.property?.name ?? callee.name;
        if (called === "require" && isModule(textOf(args[0])))
          this.sheet(textOf(args[0])!).any = true;
        if (this.makers.has(called)) return this.make(args, element, kind);
        on(callee);
        const joins = kind === "class" || JOINS.test(called ?? "");
        for (const arg of args as Node[]) this.walk(arg, element, kind, joins);
        return;
      }
      case "ObjectExpression":
      case "ArrayExpression":
        for (const part of partsOf(node)) this.walk(part, element, kind, keys);
        return;
    }
    for (const part of partsOf(node)) on(part);
  }

  /** An element: what it is, its properties, and with `createElement` what is in it. */
  private make(
    [type, props, ...rest]: Node[],
    around: Named | undefined,
    kind: Kind,
  ) {
    if (textOf(type) === undefined) this.walk(type, around, kind);
    const element: Named = { words: new Set(), classes: new Map() };
    // Nox does not make classes of what its properties say, and HTML does not either.
    const root = type?.type === "MemberExpression" ? type.object : type;
    const known =
      textOf(type) !== undefined ||
      /^@lesomnus\/nox(\/|$)/.test(this.modules.get(root?.name) ?? "");
    if (props?.type === "ObjectExpression")
      for (const part of props.properties as Node[]) {
        const name = part.type === "Property" ? nameOf(part) : undefined;
        if (name === "className" || name === "class")
          this.walk(part.value, element, "class");
        else if (name === "children") this.walk(part.value, undefined, "other");
        else if (name !== undefined)
          this.walk(part.value, element, known ? "other" : "code");
        else this.walk(part, element, "code");
      }
    else if (props) this.walk(props, around, kind);
    // Those of the JSX runtime are a key and what only errors need.
    for (const child of rest) this.walk(child, undefined, "other");
    add(this.found.elements, element.words);
    for (const [sheet, names] of element.classes) add(sheet.elements, names);
  }
}
/** What a chain of `+` puts together. */
const operands = (node: Node): Node[] =>
  node.type === "BinaryExpression" && node.operator === "+"
    ? [...operands(node.left), ...operands(node.right)]
    : [node];
