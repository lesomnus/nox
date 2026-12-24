import { move, insert, reorderableChildren, type Element } from "./structure";
import ts from "typescript";
import { createHash } from "node:crypto";
import {
  catalog,
  available,
  type ComponentName,
  type Layer,
  type Property,
} from "../../../../tooling/catalog";
import { spacing } from "../../../../src/primitives/box/box";

export const revision = (code: string) =>
  createHash("sha256").update(code).digest("hex");
type Change = { start: number; end: number; text: string };
export const apply = (code: string, { start, end, text }: Change) =>
  code.slice(0, start) + text + code.slice(end);

function literal(attr: ts.JsxAttribute) {
  const init = attr.initializer;
  if (!init) return true;
  if (ts.isStringLiteral(init)) return init.text;
  const expr = ts.isJsxExpression(init) && init.expression;
  if (!expr) return;
  if (ts.isNumericLiteral(expr)) return Number(expr.text);
  if (ts.isStringLiteral(expr)) return expr.text;
  if (expr.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (expr.kind === ts.SyntaxKind.FalseKeyword) return false;
}

export function valid(field: Property, value: unknown) {
  switch (field.kind) {
    case "text":
      return typeof value === "string" && value.length <= 512;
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

// Inspect the original TSX before Vite lowers JSX. Preview annotations never touch disk.
export function inspect(source: string, file = "screen.tsx") {
  const ast = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const names = new Map<string, ComponentName>();
  for (const s of ast.statements) {
    if (
      !ts.isImportDeclaration(s) ||
      s.importClause?.isTypeOnly ||
      !ts.isStringLiteral(s.moduleSpecifier) ||
      s.moduleSpecifier.text !== "@lesomnus/nox"
    )
      continue;
    const bindings = s.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings))
      for (const spec of bindings.elements) {
        if (spec.isTypeOnly) continue;
        const name = (spec.propertyName ?? spec.name).text;
        if (Object.hasOwn(catalog, name))
          names.set(spec.name.text, name as ComponentName);
      }
  }
  const layers: Layer[] = [];
  const elements = new Map<string, Element>();
  const locations = new Map<string, ts.JsxOpeningLikeElement>();
  function visit(node: ts.Node, depth = 0, repeated = false) {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = ts.isJsxElement(node) ? node.openingElement : node;
      const name = names.get(tag.tagName.getText(ast));
      if (name) {
        const attrs = tag.attributes.properties;
        const id = "n" + layers.length;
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
            return field;
          },
        );
        const container =
          !repeated &&
          ts.isJsxElement(node) &&
          [
            "Stack",
            "Box",
            "Section",
            "Grid",
            "GridItem",
            "Layer",
            "LayerItem",
            "AspectRatio",
          ].includes(name) &&
          !attrs.some(
            (a) =>
              ts.isJsxSpreadAttribute(a) || a.name.getText(ast) === "children",
          );
        if (
          !repeated &&
          (name === "Text" || name === "Button") &&
          ts.isJsxElement(node) &&
          node.children.length === 1
        ) {
          const child = node.children[0];
          const text =
            ts.isJsxText(child) && !/[&\n\r]/.test(child.text)
              ? child.text
              : ts.isJsxExpression(child) &&
                  child.expression &&
                  ts.isStringLiteral(child.expression)
                ? child.expression.text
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
  visit(ast);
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
  const model = { revision: revision(source), layers, file };
  function preview() {
    let code = source;
    for (const [id, tag] of [...locations].reverse()) {
      const end = tag.tagName.end;
      code = apply(code, { start: end, end, text: ` data-nox-node="${id}"` });
    }
    return code + "\nexport const __nox=" + JSON.stringify(model) + ";\n";
  }
  function edit(id: string, key: string, value: unknown) {
    const tag = locations.get(id);
    const field = layers
      .find((l) => l.id === id)
      ?.fields.find((f) => f.name === key);
    if (!tag || !field || field.locked || !valid(field, value))
      throw new Error("This property cannot be changed.");
    if (field.value === value) return source;
    if (key === "content") {
      const node = elements.get(id)!;
      if (!ts.isJsxElement(node)) throw new Error("Invalid text target");
      const child = node.children[0];
      if (ts.isJsxExpression(child) && child.expression)
        return apply(source, {
          start: child.expression.getStart(),
          end: child.expression.end,
          text: JSON.stringify(value),
        });
      return apply(source, {
        start: child.pos,
        end: child.end,
        text: "{" + JSON.stringify(value) + "}",
      });
    }
    const attr = tag.attributes.properties.find(
      (a) => ts.isJsxAttribute(a) && a.name.getText(ast) === key,
    );
    const printed =
      typeof value === "string" && field.kind !== "text"
        ? JSON.stringify(value)
        : `{${JSON.stringify(value)}}`;
    if (!attr || !ts.isJsxAttribute(attr)) {
      const end = tag.attributes.end;
      return apply(source, { start: end, end, text: ` ${key}=${printed}` });
    }
    const init = attr.initializer;
    if (!init)
      return apply(source, {
        start: attr.end,
        end: attr.end,
        text: "=" + printed,
      });
    if (
      ts.isStringLiteral(init) &&
      (typeof value !== "string" || field.kind === "text")
    )
      return apply(source, {
        start: init.getStart(ast),
        end: init.end,
        text: printed,
      });
    const target = ts.isJsxExpression(init) ? init.expression! : init;
    const text =
      typeof value === "string" &&
      field.kind !== "text" &&
      ts.isStringLiteral(target) &&
      source[target.getStart(ast)] === "'"
        ? `'${value}'`
        : JSON.stringify(value);
    return apply(source, {
      start: target.getStart(ast),
      end: target.end,
      text,
    });
  }
  return {
    model,
    preview,
    edit,
    insert(id: string, name: string) {
      if (
        typeof name !== "string" ||
        !layers.some(
          (l) => l.id === id && l.container && available(l.name).includes(name),
        )
      )
        throw new Error("Choose a container.");
      return insert(source, elements.get(id)!, name, names);
    },
    move(id: string, to: string) {
      const node = elements.get(id),
        destination = elements.get(to);
      if (
        !node ||
        !destination ||
        !layers.some((l) => l.container && elements.get(l.id) === node.parent)
      )
        throw new Error("Choose siblings in a container.");
      return move(source, node, destination);
    },
  };
}
