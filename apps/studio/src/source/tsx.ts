import ts from "typescript";
import { createHash } from "node:crypto";
import {
  available,
  components,
  containers,
  holdsText,
  paletteItem,
  type ComponentName,
  type Layer,
  type Model,
  type Property,
} from "../../../../tooling/catalog";
import { EditError } from "./error";
import {
  applyChanges,
  copy,
  insertion,
  isElement,
  place,
  relocate,
  removal,
  surround,
  unchanged,
  type Change,
  type Edited,
  type Element,
} from "./layout";
import {
  printAttribute,
  printContent,
  printLiteral,
  type Value,
} from "./print";
import { analyze, isIntrinsic } from "./scope";
import {
  move,
  reference,
  reorderableChildren,
  type NoxImports,
} from "./structure";
import { illFormed, valid } from "./value";

export const revision = (code: string) =>
  createHash("sha256").update(code).digest("hex");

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
  if (
    ts.isPrefixUnaryExpression(expr) &&
    expr.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(expr.operand)
  )
    return -Number(expr.operand.text);
  if (expr.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (expr.kind === ts.SyntaxKind.FalseKeyword) return false;
  return stringLiteral(expr);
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
      if (Object.hasOwn(components, name))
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
  const { resolve, isShared, isSameScope } = analyze(ast);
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
      Object.hasOwn(components, tag.name.text)
    )
      return tag.name.text as ComponentName;
  }
  const layers: Layer[] = [];
  const elements = new Map<string, Element>();
  const locations = new Map<string, ts.JsxOpeningLikeElement>();
  // Rendered in one place only, so an edit changes a single element.
  const fixedIds = new Set<string>();
  // Line breaks inside these are part of a value.
  const verbatim: { start: number; end: number }[] = [];
  function visit(node: ts.Node, depth = 0, repeated = false) {
    if (ts.isStringLiteral(node) || ts.isTemplateLiteralToken(node))
      verbatim.push({ start: node.getStart(ast), end: node.end });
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
        if (fixed) fixedIds.add(id);
        const fields = Object.entries(components[name].props).map(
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
          holdsText(name) &&
          ts.isJsxElement(node) &&
          node.children.length === 1
        ) {
          const child = node.children[0];
          const text = ts.isJsxText(child)
            ? /[&\n\r]/.test(child.text) || !child.text.trim()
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
          start: node.getStart(ast),
          end: node.end,
          depth,
          index:
            fixed && ts.isJsxElement(node.parent)
              ? node.parent.children.filter(isElement).indexOf(node)
              : undefined,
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
  const notContainer = () =>
    new EditError("not_container", "Choose a container.");
  const unavailable = () =>
    new EditError(
      "unavailable_component",
      "This component cannot be added here.",
    );
  const shared = () =>
    new EditError(
      "shared_node",
      "Code renders this layer more than once. Change it in the source.",
    );
  const named = (name: ComponentName, near: Element) =>
    reference(
      ast,
      name,
      imports,
      (local) => !!resolve(local, near.getStart(ast)),
    );
  /** An element that can leave its place without changing the code around it. */
  function child(id: string) {
    const found = find(id);
    if (!fixedIds.has(id)) throw shared();
    if (found.layer.index === undefined)
      throw new EditError(
        "not_child",
        "Code decides where this layer appears. Change it in the source.",
      );
    return found;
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
    unset(id: string, key: string): Edited {
      const { layer, tag } = find(id);
      const field = layer.fields.find((f) => f.name === key);
      if (!field)
        throw new EditError(
          "unknown_property",
          "This property cannot be changed.",
        );
      if (field.locked)
        throw new EditError(
          "locked_property",
          "This property cannot be changed.",
        );
      if (field.required || key === "content")
        throw new EditError(
          "required_property",
          "This component needs the property.",
        );
      const attrs = tag.attributes.properties;
      const at = attrs.findIndex(
        (a) => ts.isJsxAttribute(a) && a.name.getText(ast) === key,
      );
      if (at < 0) return unchanged(source);
      const range = { start: attrs[at].getStart(ast), end: attrs[at].end };
      const previous = at ? attrs[at - 1].end : tag.attributes.pos;
      // A comment in front of the property stays where it is.
      const commented = source.slice(previous, range.start).trim();
      return applyChanges(source, [
        commented
          ? removal(source, range)
          : { start: previous, end: range.end, text: "" },
      ]);
    },
    insert(id: string, name: string, index?: number): Edited {
      const { layer, node } = find(id);
      if (!layer.container) throw notContainer();
      const item = paletteItem(name);
      if (!item || !available(layer.name).includes(item.component))
        throw unavailable();
      const target = place(source, node as ts.JsxElement, index);
      const { tag, changes } = named(item.component, node);
      return applyChanges(source, [
        ...changes,
        insertion(target, item.snippet(tag)),
      ]);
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
    reparent(id: string, to: string, index?: number): Edited {
      const { layer, node } = child(id);
      const { layer: parent, node: container } = find(to);
      if (!parent.container) throw notContainer();
      if (parent.start >= layer.start && parent.end <= layer.end)
        throw new EditError(
          "own_descendant",
          "A layer cannot be moved into itself.",
        );
      // Only elements with a closing tag are containers.
      const destination = container as ts.JsxElement;
      const target = place(source, destination, index);
      if (destination === node.parent) {
        const siblings = destination.children.filter(isElement);
        const from = siblings.indexOf(node);
        const slot = index ?? siblings.length;
        if (slot === from || slot === from + 1) return unchanged(source);
      } else if (!available(parent.name).includes(layer.name))
        throw unavailable();
      if (!isSameScope(layer.start, parent.start))
        throw new EditError(
          "different_scope",
          "This layer may use values that do not exist there. Move it in the source.",
        );
      return relocate(source, layer, target, verbatim);
    },
    wrap(id: string, name: string): Edited {
      const { layer, node } = find(id);
      if (!fixedIds.has(id)) throw shared();
      const item = paletteItem(name);
      const around = byElement.get(node.parent as Element);
      if (
        !item ||
        !containers.includes(item.component) ||
        !available(item.component).includes(layer.name) ||
        (around && !available(around.name).includes(item.component))
      )
        throw unavailable();
      const { tag, changes } = named(item.component, node);
      const snippet = item.snippet(tag);
      const close = `</${tag}>`;
      // Presets with content of their own have no place for the element.
      if (!snippet.endsWith(">" + close)) throw unavailable();
      return applyChanges(source, [
        ...changes,
        ...surround(
          source,
          layer,
          snippet.slice(0, -close.length),
          close,
          verbatim,
        ),
      ]);
    },
    duplicate(id: string): Edited {
      return applyChanges(source, [copy(source, child(id).layer)]);
    },
    remove(id: string): Edited {
      return applyChanges(source, [removal(source, child(id).layer)]);
    },
  };
  return {
    model,
    preview,
    broken,
    operations,
    edit: (id: string, key: string, value: unknown) =>
      operations.set(id, key, value).source,
    insert: (id: string, name: string, index?: number) =>
      operations.insert(id, name, index).source,
    move: (id: string, to: string) => operations.move(id, to).source,
  };
}
