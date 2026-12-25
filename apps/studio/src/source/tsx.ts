import {
  applyChanges,
  move,
  insert,
  reorderableChildren,
  unchanged,
  type Change,
  type Edited,
  type Element,
  type NoxImports,
} from "./structure";
import ts from "typescript";
import { createHash } from "node:crypto";
import {
  catalog,
  containers,
  available,
  type ComponentName,
  type Layer,
  type Model,
  type Property,
} from "../../../../tooling/catalog";
import { spacing } from "../../../../src/primitives/box/box";
import { EditError } from "./error";
import {
  printAttribute,
  printContent,
  printLiteral,
  type Value,
} from "./print";
import { analyze, isIntrinsic } from "./scope";

export const revision = (code: string) =>
  createHash("sha256").update(code).digest("hex");

// A lone surrogate cannot be stored in a UTF-8 file.
const illFormed = /\p{Surrogate}/u;
const entity = /&(#\d+|#[xX][\da-fA-F]+|[A-Za-z][A-Za-z\d]*);/;

function stringLiteral(node: ts.Node | undefined) {
  return node && ts.isStringLiteral(node) && !illFormed.test(node.text)
    ? node.text
    : undefined;
}

function literal(attr: ts.JsxAttribute) {
  const init = attr.initializer;
  if (!init) return true;
  // Entities are decoded at runtime, so the raw text is not the value.
  if (ts.isStringLiteral(init))
    return entity.test(init.text) ? undefined : init.text;
  const expr = ts.isJsxExpression(init) && init.expression;
  if (!expr) return;
  if (ts.isNumericLiteral(expr)) return Number(expr.text);
  if (expr.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (expr.kind === ts.SyntaxKind.FalseKeyword) return false;
  return stringLiteral(expr);
}

export function valid(field: Property, value: unknown): value is Value {
  switch (field.kind) {
    case "text":
      return (
        typeof value === "string" &&
        value.length <= 512 &&
        !illFormed.test(value)
      );
    case "boolean":
      return typeof value === "boolean";
    case "choice":
      return typeof value === "string" && field.options.includes(value);
    case "space":
      if (typeof value === "string") return Object.hasOwn(spacing, value);
  }
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= (field.min ?? 0) &&
    (field.min === undefined || Number.isInteger(value))
  );
}

function noxImports(ast: ts.SourceFile) {
  const imports: NoxImports = { names: new Map(), namespaces: new Set() };
  for (const s of ast.statements) {
    if (
      !ts.isImportDeclaration(s) ||
      s.importClause?.isTypeOnly ||
      !ts.isStringLiteral(s.moduleSpecifier) ||
      s.moduleSpecifier.text !== "@lesomnus/nox"
    )
      continue;
    const bindings = s.importClause?.namedBindings;
    if (!bindings) continue;
    if (ts.isNamespaceImport(bindings)) {
      imports.namespaces.add(bindings.name.text);
      continue;
    }
    if (bindings.elements.length) imports.extendable ??= bindings;
    for (const spec of bindings.elements) {
      if (spec.isTypeOnly) continue;
      const name = (spec.propertyName ?? spec.name).text;
      if (Object.hasOwn(catalog, name))
        imports.names.set(spec.name.text, name as ComponentName);
    }
  }
  return imports;
}

// Inspect the original TSX before Vite lowers JSX. Preview annotations never touch disk.
export function inspect(source: string, file = "screen.tsx") {
  const ast = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  // The parser recovers from errors, but positions in a broken file cannot be trusted.
  const broken =
    (ast as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics
      .length > 0;
  const imports = noxImports(ast);
  const { resolve, isShared } = analyze(ast);
  function component(tag: ts.JsxTagNameExpression) {
    const at = tag.getStart(ast);
    if (ts.isIdentifier(tag))
      return isIntrinsic(tag.text) || resolve(tag.text, at)
        ? undefined
        : imports.names.get(tag.text);
    if (
      ts.isPropertyAccessExpression(tag) &&
      ts.isIdentifier(tag.expression) &&
      imports.namespaces.has(tag.expression.text) &&
      !resolve(tag.expression.text, at) &&
      Object.hasOwn(catalog, tag.name.text)
    )
      return tag.name.text as ComponentName;
  }
  const layers: Layer[] = [];
  const elements = new Map<string, Element>();
  const locations = new Map<string, ts.JsxOpeningLikeElement>();
  function visit(node: ts.Node, depth = 0, repeated = false) {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = ts.isJsxElement(node) ? node.openingElement : node;
      const name = component(tag.tagName);
      if (name) {
        const attrs = tag.attributes.properties;
        const id = "n" + layers.length;
        const shared = isShared(tag.getStart(ast));
        const fixed = !repeated && !shared;
        elements.set(id, node);
        locations.set(id, tag);
        const fields = Object.entries(catalog[name]).map(
          ([key, spec]): Property => {
            const field: Property = { ...spec, name: key };
            const attr = attrs.find(
              (a) => ts.isJsxAttribute(a) && a.name.getText(ast) === key,
            );
            if (attr && ts.isJsxAttribute(attr)) {
              field.value = literal(attr);
              if (!valid(field, field.value))
                field.locked = attr.initializer?.getText(ast) ?? "Expression";
            }
            if (
              attrs.filter(
                (a) => ts.isJsxAttribute(a) && a.name.getText(ast) === key,
              ).length > 1
            )
              field.locked = "Duplicate attribute";
            if (repeated) field.locked = "Shared expression";
            if (attrs.some((a) => ts.isJsxSpreadAttribute(a)))
              field.locked = "Spread props";
            if (shared) field.locked = "Shared component";
            return field;
          },
        );
        const container =
          fixed &&
          ts.isJsxElement(node) &&
          containers.includes(name) &&
          !attrs.some(
            (a) =>
              ts.isJsxSpreadAttribute(a) || a.name.getText(ast) === "children",
          );
        if (
          fixed &&
          (name === "Text" || name === "Button") &&
          ts.isJsxElement(node) &&
          node.children.length === 1
        ) {
          const child = node.children[0];
          const text = ts.isJsxText(child)
            ? /[&\n\r]/.test(child.text)
              ? undefined
              : child.text
            : ts.isJsxExpression(child)
              ? stringLiteral(child.expression)
              : undefined;
          if (text !== undefined)
            fields.unshift({ kind: "text", name: "content", value: text });
        }
        layers.push({
          id,
          name,
          container,
          line: ast.getLineAndCharacterOfPosition(tag.getStart(ast)).line + 1,
          depth,
          opening: tag.getText(ast),
          fields,
        });
        depth++;
      }
    }
    ts.forEachChild(node, (child) =>
      visit(child, depth, repeated || ts.isCallExpression(node)),
    );
  }
  if (!broken) visit(ast);
  // Only expose direct siblings the source rewriter can move safely.
  const byElement = new Map(
    layers.map((layer) => [elements.get(layer.id)!, layer]),
  );
  for (const [parent, layer] of byElement) {
    if (!layer.container) continue;
    const group = reorderableChildren(parent).flatMap(
      (n) => byElement.get(n) ?? [],
    );
    if (group.length > 1)
      for (const item of group) item.reorderGroup = layer.id;
  }
  const model: Model = { revision: revision(source), layers, file };
  function preview() {
    const marks = [...locations].map(([id, tag]) => {
      // Type arguments belong to the tag name, so the attribute goes after them.
      const at = tag.attributes.pos;
      return { start: at, end: at, text: ` data-nox-node="${id}"` };
    });
    return (
      applyChanges(source, marks).source +
      "\nexport const __nox=" +
      JSON.stringify(model) +
      ";\n"
    );
  }
  function find(id: string) {
    if (broken)
      throw new EditError(
        "syntax",
        "Fix the syntax errors in this file before editing.",
      );
    const layer = layers.find((l) => l.id === id);
    if (!layer)
      throw new EditError("unknown_node", "This component no longer exists.");
    return { layer, node: elements.get(id)!, tag: locations.get(id)! };
  }
  function contentChange(node: Element, value: string): Change {
    const child = (node as ts.JsxElement).children[0];
    const expr = ts.isJsxExpression(child) && child.expression;
    if (!expr)
      return { start: child.pos, end: child.end, text: printContent(value) };
    const start = expr.getStart(ast);
    return { start, end: expr.end, text: printLiteral(value, source[start]) };
  }
  function attributeChange(
    tag: ts.JsxOpeningLikeElement,
    key: string,
    value: Value,
  ): Change {
    const attr = tag.attributes.properties.find(
      (a) => ts.isJsxAttribute(a) && a.name.getText(ast) === key,
    );
    if (!attr || !ts.isJsxAttribute(attr)) {
      const end = tag.attributes.end;
      return { start: end, end, text: ` ${key}=${printAttribute(value)}` };
    }
    const init = attr.initializer;
    if (!init)
      return {
        start: attr.end,
        end: attr.end,
        text: "=" + printAttribute(value),
      };
    const start = init.getStart(ast);
    if (ts.isStringLiteral(init))
      return {
        start,
        end: init.end,
        text: printAttribute(value, source[start]),
      };
    const expr = (init as ts.JsxExpression).expression!;
    const from = expr.getStart(ast);
    if (ts.isStringLiteral(expr))
      return {
        start: from,
        end: expr.end,
        text: printLiteral(value, source[from]),
      };
    // Drop the braces around a number that becomes a token, unless they also hold a comment.
    const bare =
      typeof value === "string" &&
      !source.slice(start + 1, from).trim() &&
      !source.slice(expr.end, init.end - 1).trim();
    return bare
      ? { start, end: init.end, text: printAttribute(value) }
      : { start: from, end: expr.end, text: printLiteral(value) };
  }
  const operations = {
    set(id: string, key: string, value: unknown): Edited {
      const { layer, node, tag } = find(id);
      const field = layer.fields.find((f) => f.name === key);
      const reject = (code: "unknown_property" | "locked_property") =>
        new EditError(code, "This property cannot be changed.");
      if (!field) throw reject("unknown_property");
      if (field.locked) throw reject("locked_property");
      if (!valid(field, value))
        throw new EditError(
          "invalid_value",
          "This value is not allowed for the property.",
        );
      if (field.value === value) return unchanged(source);
      return applyChanges(source, [
        key === "content"
          ? contentChange(node, value as string)
          : attributeChange(tag, key, value),
      ]);
    },
    insert(id: string, name: string): Edited {
      const { layer, node } = find(id);
      if (!layer.container)
        throw new EditError("not_container", "Choose a container.");
      if (!available(layer.name).includes(name))
        throw new EditError(
          "unavailable_component",
          "This component cannot be added here.",
        );
      return insert(
        source,
        node as ts.JsxElement,
        name as ComponentName,
        imports,
        (local) => !!resolve(local, node.getStart(ast)),
      );
    },
    move(id: string, to: string): Edited {
      const { node } = find(id);
      const { node: destination } = find(to);
      if (!byElement.get(node.parent as Element)?.container)
        throw new EditError(
          "not_siblings",
          "Only direct siblings in a container can be reordered.",
        );
      return move(source, node, destination);
    },
  };
  return {
    model,
    preview,
    broken,
    operations,
    // Positions of the layers, used to follow a node through an edit.
    starts: new Map(
      [...elements].map(([id, node]) => [id, node.getStart(ast)]),
    ),
    edit: (id: string, key: string, value: unknown) =>
      operations.set(id, key, value).source,
    insert: (id: string, name: string) => operations.insert(id, name).source,
    move: (id: string, to: string) => operations.move(id, to).source,
  };
}
