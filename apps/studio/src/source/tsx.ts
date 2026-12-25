import ts from "typescript";
import { createHash } from "node:crypto";
import {
  components,
  containers,
  expand,
  holdsText,
  infoOf,
  nestingProblem,
  paletteItem,
  type ComponentName,
  type LayerScope,
  type Path,
  type PropField,
  type Value as AnyValue,
  type WireLayer,
  type WireModel,
  type WireProperty,
} from "../../../../tooling/catalog";
import { lastOf } from "./array";
import {
  addAttribute,
  attributeName,
  attributesNamed,
  changeAttribute,
  expressionOf,
  literalOf,
} from "./attribute";
import { declaredProps, inferField, isHidden } from "./component";
import { changeContent, contentOf } from "./content";
import { EditError } from "./error";
import { duplicateIds, idsIn, renameIds } from "./ids";
import {
  applyChanges,
  copy,
  indentOf,
  insertion,
  isElement,
  isPair,
  newlineOf,
  place,
  reindent,
  relocate,
  removal,
  surround,
  unchanged,
  type Change,
  type Edited,
  type Element,
  type Pair,
} from "./layout";
import {
  check,
  compare,
  firstPart,
  hasLock,
  insertPart,
  isStructured,
  partsOf,
  removePart,
  scalar,
  setPart,
  unsetPart,
} from "./literal";
import { callAround, placementOf } from "./placement";
import { analyze, isIntrinsic } from "./scope";
import { readSnippet } from "./snippet";
import {
  move,
  reference,
  reorderableChildren,
  type NoxImports,
} from "./structure";
import { attributeOf, excerpt } from "./text";
import { illFormed, valid } from "./value";

export const revision = (code: string) =>
  createHash("sha256").update(code).digest("hex");

const NOX = "@lesomnus/nox";

/** What each name in the file is imported as. */
type Imported = { module: string; name: string };
function importsOf(ast: ts.SourceFile) {
  const nox: NoxImports = { names: new Map(), namespaces: new Set() };
  const all = new Map<string, Imported>();
  for (const s of ast.statements) {
    if (
      !ts.isImportDeclaration(s) ||
      s.importClause?.isTypeOnly ||
      !ts.isStringLiteral(s.moduleSpecifier)
    )
      continue;
    const module = s.moduleSpecifier.text;
    const own = module === NOX;
    if (s.importClause?.name)
      all.set(s.importClause.name.text, { module, name: "default" });
    const bindings = s.importClause?.namedBindings;
    if (!bindings) continue;
    if (ts.isNamespaceImport(bindings)) {
      all.set(bindings.name.text, { module, name: "*" });
      if (own) nox.namespaces.add(bindings.name.text);
      continue;
    }
    if (own && bindings.elements.length) nox.extendable ??= bindings;
    for (const spec of bindings.elements) {
      if (spec.isTypeOnly) continue;
      const name = (spec.propertyName ?? spec.name).text;
      all.set(spec.name.text, { module, name });
      if (own && Object.hasOwn(components, name))
        nox.names.set(spec.name.text, name as ComponentName);
    }
  }
  return { nox, all };
}

type Info = {
  layer: WireLayer;
  node: Element;
  tag?: ts.JsxOpeningLikeElement;
  /** Every property that can be set, in the order of the catalog. */
  specs: Map<string, PropField>;
  /** Rendered in one place only, so an edit changes a single element. */
  fixed: boolean;
};
type Options = { path?: Path; scope?: LayerScope };

/** The properties that tell one layer from another, the most telling first. */
const telling = ["title", "label", "aria-label", "alt", "placeholder", "name"];
function labelOf(text: string | undefined, fields: readonly WireProperty[]) {
  const values = telling.map(
    (name) => fields.find((f) => f.name === name)?.value,
  );
  for (const value of [text, ...values])
    if (typeof value === "string" && value.trim()) return excerpt(value, 40);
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
  const { nox: imports, all: imported } = importsOf(ast);
  const { resolve, sharedAt, isSameScope } = analyze(ast);
  const lineOf = (at: number) => ast.getLineAndCharacterOfPosition(at).line + 1;

  /** What an element with a tag of the catalog, the file or another module is. */
  type Kind = Partial<
    Pick<WireLayer, "local" | "definition" | "external" | "module" | "fragment">
  > & { name: string; declaration?: ts.Node };
  function kindOf(node: Element): Kind | undefined {
    if (ts.isJsxFragment(node)) return { name: "Fragment", fragment: true };
    const { tagName: tag } = ts.isJsxElement(node) ? node.openingElement : node;
    const member = ts.isPropertyAccessExpression(tag);
    const object = member ? tag.expression : tag;
    if (!ts.isIdentifier(object)) return;
    if (!member && isIntrinsic(object.text)) return;
    const declared = resolve(object.text, tag.getStart(ast));
    if (declared)
      return member
        ? undefined
        : {
            name: object.text,
            local: true,
            definition: { line: lineOf(declared.at), start: declared.at },
            declaration: declared.node,
          };
    const source = imported.get(object.text);
    if (!source) return;
    const { module } = source;
    const name = member ? tag.name.text : source.name;
    if (
      member &&
      source.name !== "*" &&
      !(module === "react" && source.name === "default")
    )
      return;
    if (module === "react" && name === "Fragment")
      return { name, fragment: true };
    if (module === NOX && Object.hasOwn(components, name)) return { name };
    return {
      name: member ? `${object.text}.${name}` : object.text,
      external: true,
      module,
    };
  }

  function specsOf(kind: Kind, tag?: ts.JsxOpeningLikeElement) {
    if (kind.fragment) return new Map<string, PropField>();
    if (!kind.local && !kind.external)
      return new Map(
        Object.entries(components[kind.name as ComponentName].props),
      );
    const specs = kind.declaration
      ? declaredProps(ast, kind.declaration)
      : new Map<string, PropField>();
    for (const attr of tag?.attributes.properties ?? []) {
      const name = attributeName(attr);
      if (name === undefined || specs.has(name) || isHidden(name)) continue;
      const { initializer } = attr as ts.JsxAttribute;
      const quoted = !!initializer && ts.isStringLiteral(initializer);
      const expr = expressionOf(attr as ts.JsxAttribute);
      specs.set(name, inferField(initializer && (expr ?? initializer), quoted));
    }
    return specs;
  }

  function read(name: string, spec: PropField, attr: ts.JsxAttribute) {
    const field: WireProperty = { name };
    const expr = expressionOf(attr);
    if (isStructured(spec, expr)) {
      field.parts = partsOf(spec, expr);
      field.source = expr.getText(ast);
      if (ts.isObjectLiteralExpression(expr)) field.single = true;
      return field;
    }
    field.value = literalOf(attr);
    if (!valid(spec, field.value)) {
      const { initializer } = attr;
      field.locked = initializer?.getText(ast) ?? "Expression";
      field.line = lineOf((initializer ?? attr).getStart(ast));
    }
    return field;
  }

  const infos: Info[] = [];
  const byId = new Map<string, Info>();
  const byElement = new Map<ts.Node, Info>();
  const count = { n: 0, x: 0 };
  // Line breaks inside these are part of a value.
  const verbatim: { start: number; end: number }[] = [];
  function add(node: Element, kind: Kind, depth: number, repeated: boolean) {
    const tag = ts.isJsxFragment(node)
      ? undefined
      : ts.isJsxElement(node)
        ? node.openingElement
        : node;
    const start = node.getStart(ast);
    const { declaration: _, name, ...flags } = kind;
    const foreign = !!(kind.local || kind.external || kind.fragment);
    const attrs = tag?.attributes.properties ?? [];
    const spread = attrs.some((a) => ts.isJsxSpreadAttribute(a));
    const shared = sharedAt(start);
    const fixed = !repeated && !shared;
    const scope = shared ? "definition" : repeated ? "template" : undefined;
    const specs = specsOf(kind, tag);
    // The widest reason wins.
    const everywhere = shared
      ? "Shared component"
      : spread
        ? "Spread props"
        : repeated
          ? "Shared expression"
          : undefined;
    /** Its own source says more about a property than the reason all of them share. */
    const lock = (field: WireProperty, byTag: boolean): WireProperty => {
      const reason = byTag || !spread ? everywhere : scope && everywhere;
      return !reason || field.locked !== undefined
        ? field
        : {
            ...field,
            locked: reason,
            ...(scope && !(byTag && spread) && { unlock: scope }),
          };
    };
    const fields: WireProperty[] = [];
    const content =
      tag && !kind.fragment && (foreign || holdsText(name))
        ? contentOf(
            source,
            node,
            !foreign && infoOf(name)?.slots.children?.accepts !== "any",
            (child) => !!kindOf(child),
            lineOf,
          )
        : undefined;
    for (const field of content?.fields ?? []) fields.push(lock(field, false));
    for (const [key, spec] of specs) {
      const [attr, second] = tag ? attributesNamed(tag, key) : [];
      if (!attr && !foreign) continue;
      const field = attr ? read(key, spec, attr) : { name: key };
      if (second) {
        field.locked = "Duplicate attribute";
        field.line = lineOf(second.getStart(ast));
      }
      fields.push(lock({ ...(foreign && spec), ...field }, true));
    }
    const label = labelOf(content?.label, fields);
    const { parent } = node;
    const index =
      fixed && isElement(parent)
        ? (parent as Pair).children.filter(isElement).indexOf(node)
        : undefined;
    const children = ts.isJsxSelfClosingElement(node)
      ? undefined
      : node.children;
    const id = foreign ? `x${count.x++}` : `n${count.n++}`;
    const layer: WireLayer = {
      id,
      name,
      ...flags,
      line: lineOf(start),
      start,
      end: node.end,
      openingEnd: ts.isJsxFragment(node) ? node.openingFragment.end : tag!.end,
      depth,
      ...(index === undefined
        ? {
            placement: shared
              ? {
                  by: "component",
                  reason: `Inside ${shared.name}, which is used more than once (line ${lineOf(shared.at)})`,
                  line: lineOf(shared.at),
                }
              : repeated
                ? callAround(node)
                : placementOf(node),
          }
        : { index }),
      container:
        fixed &&
        !!children &&
        (kind.fragment ||
          (foreign
            ? children.some(isElement)
            : containers.includes(name as ComponentName))) &&
        !attrs.some(
          (a) => ts.isJsxSpreadAttribute(a) || attributeName(a) === "children",
        ),
      ...(label && { label }),
      ...(everywhere && !kind.fragment && { locked: everywhere }),
      ...(scope && !spread && !kind.fragment && { scope }),
      ...(repeated && { repeated }),
      fields,
    };
    const info = { layer, node, tag, specs, fixed };
    infos.push(info);
    byId.set(id, info);
    byElement.set(node, info);
  }
  function visit(node: ts.Node, depth = 0, repeated = false) {
    if (ts.isStringLiteral(node) || ts.isTemplateLiteralToken(node))
      verbatim.push({ start: node.getStart(ast), end: node.end });
    if (isElement(node)) {
      const kind = kindOf(node);
      if (kind) add(node, kind, depth++, repeated);
    }
    ts.forEachChild(node, (child) =>
      visit(child, depth, repeated || ts.isCallExpression(node)),
    );
  }
  if (!broken) visit(ast);
  // Only expose direct siblings the source rewriter can move safely.
  for (const { layer, node } of infos) {
    if (!layer.container) continue;
    const group = reorderableChildren(node).flatMap(
      (n) => byElement.get(n) ?? [],
    );
    if (group.length > 1)
      for (const item of group) item.layer.reorderGroup = layer.id;
  }
  const ids = broken ? [] : idsIn(ast);
  const problems = duplicateIds(
    ids,
    lineOf,
    (at) =>
      lastOf(infos, ({ layer }) => layer.start <= at && at < layer.end)?.layer
        .id,
  );
  const wire: WireModel = {
    version: 2,
    revision: revision(source),
    file,
    layers: infos.map((i) => i.layer),
    ...(problems.length && { problems }),
  };

  function preview() {
    const marks = infos.flatMap(({ layer, tag }) => {
      if (!tag || layer.fragment || layer.module === "react") return [];
      // Type arguments belong to the tag name, so the attribute goes after them.
      const at = tag.attributes.pos;
      // A component of the app may pass its props on to an element with a mark of its own.
      const name =
        layer.local || layer.external ? "data-nox-instance" : "data-nox-node";
      return [{ start: at, end: at, text: ` ${name}="${layer.id}"` }];
    });
    return applyChanges(source, marks).source;
  }
  function find(id: string) {
    if (broken)
      throw new EditError(
        "syntax",
        "Fix the syntax errors in this file before editing.",
      );
    const info = byId.get(id);
    if (!info)
      throw new EditError("unknown_node", "This component no longer exists.");
    return info;
  }
  const refuse = (
    code:
      | "unknown_property"
      | "locked_property"
      | "required_property"
      | "invalid_path",
  ) =>
    new EditError(
      code,
      code === "required_property"
        ? "This component needs the property."
        : code === "invalid_path"
          ? "This part of the value does not exist."
          : "This property cannot be changed.",
    );
  const isContent = (name: string) => /^content(\.\d+)?$/.test(name);
  /** A property that a command with this scope can change. */
  function property(id: string, name: string, scope?: LayerScope) {
    const info = find(id);
    const { layer, tag, specs } = info;
    const field = layer.fields.find((f) => f.name === name);
    const spec: PropField | undefined =
      field && isContent(name) && !specs.has(name)
        ? { kind: "text" }
        : specs.get(name);
    if (!spec) throw refuse("unknown_property");
    const { locked, unlock } = field ?? {
      locked: layer.locked,
      unlock: layer.scope,
    };
    if (locked !== undefined && !(unlock && unlock === scope))
      throw refuse("locked_property");
    const attr = tag && attributesNamed(tag, name)[0];
    const expr = attr && expressionOf(attr);
    return {
      ...info,
      tag: tag!,
      spec,
      field,
      attr,
      structure: isStructured(spec, expr) ? expr : undefined,
    };
  }
  const apply = (change: Change | undefined) =>
    change ? applyChanges(source, [change]) : unchanged(source);

  const notContainer = () =>
    new EditError("not_container", "Choose a container.");
  const unavailable = () =>
    new EditError(
      "unavailable_component",
      "This component cannot be added here.",
    );
  const because = (layer: WireLayer) =>
    `${layer.placement?.reason ?? "Code renders this layer more than once"}. Change it in the source.`;
  const shared = (layer: WireLayer) =>
    new EditError("shared_node", because(layer));
  const named = (name: ComponentName, near: Element) =>
    reference(
      ast,
      name,
      imports,
      (local) => !!resolve(local, near.getStart(ast)),
    );
  /** The layers directly inside an element, without those that code puts there. */
  const inside = (node: Element) =>
    isPair(node) ? node.children.flatMap((n) => byElement.get(n) ?? []) : [];
  /** The children that are not blank text. */
  const visible = (node: Pair) =>
    node.children.filter((n) => !ts.isJsxText(n) || n.text.trim());
  /** An element that can leave its place without changing the code around it. */
  function child(id: string) {
    const found = find(id);
    if (!found.fixed) throw shared(found.layer);
    if (found.layer.index === undefined)
      throw new EditError("not_child", because(found.layer));
    return found;
  }
  /** The catalog name of a layer. The name of any other component means nothing to the catalog. */
  const known = (layer: WireLayer | undefined) =>
    !layer || layer.local || layer.external || layer.fragment ? "" : layer.name;
  /** Whether a layer can hold a component. A fragment holds what the layer around it does. */
  function fits(parent: Info | undefined, name: string): boolean {
    if (parent?.layer.fragment)
      return fits(byElement.get(parent.node.parent), name);
    return !nestingProblem(name, [known(parent?.layer)]);
  }
  const operations = {
    set(id: string, key: string, value: AnyValue, options: Options = {}) {
      const { path, scope } = options;
      const { node, tag, spec, field, attr, structure, specs } = property(
        id,
        key,
        scope,
      );
      if (path?.length) {
        if (!attr || !structure) throw refuse("invalid_path");
        return apply(setPart(source, spec, structure, path, value));
      }
      if (isContent(key) && !specs.has(key)) {
        // Text can be longer than any property.
        if (
          typeof value !== "string" ||
          value.length > 10_000 ||
          illFormed.test(value)
        )
          throw new EditError(
            "invalid_value",
            "This value is not allowed for the property.",
          );
        if (field!.value === value) return unchanged(source);
        return apply(changeContent(source, node as ts.JsxElement, key, value));
      }
      check(spec, value);
      if (structure && compare(spec, structure, value))
        return unchanged(source);
      if (!attr)
        return apply(addAttribute(source, tag, key, value, [...specs.keys()]));
      if (field?.value === value) return unchanged(source);
      return apply(changeAttribute(source, attr, value));
    },
    unset(id: string, key: string, { path, scope }: Options = {}): Edited {
      const { tag, spec, attr, structure, specs } = property(id, key, scope);
      if (path?.length) {
        if (!structure) throw refuse("invalid_path");
        return apply(unsetPart(source, spec, structure, path));
      }
      if (spec.required || !specs.has(key)) throw refuse("required_property");
      if (!attr) return unchanged(source);
      if (structure && partsOf(spec, structure).some(hasLock))
        throw refuse("locked_property");
      return removeAttribute(tag, attr);
    },
    list(
      id: string,
      key: string,
      change:
        | { op: "insert"; index?: number; value: AnyValue }
        | { op: "remove"; index: number },
      { path = [], scope }: Options = {},
    ): Edited {
      const { tag, spec, attr, structure, specs } = property(id, key, scope);
      if (!structure) {
        const takesList =
          spec.kind === "breakpoints" || ("tracks" in spec && spec.tracks);
        if (attr || path.length || change.op === "remove" || !takesList)
          throw refuse("invalid_path");
        if (change.index)
          throw new EditError("invalid_index", "This position does not exist.");
        const value = firstPart(spec, change.value);
        return apply(addAttribute(source, tag, key, value, [...specs.keys()]));
      }
      if (change.op === "insert")
        return apply(
          insertPart(source, spec, structure, path, change.index, change.value),
        );
      const removed = removePart(source, spec, structure, path, change.index);
      if (removed || path.length) return apply(removed);
      if (spec.required) throw refuse("required_property");
      return removeAttribute(tag, attr!);
    },
    insert(id: string, name: string, index?: number): Edited {
      const info = find(id);
      if (!info.layer.container) throw notContainer();
      const item = paletteItem(name);
      if (!item || !fits(info, item.component)) throw unavailable();
      const target = place(source, info.node as Pair, index);
      const { tag, changes } = named(item.component, info.node);
      return applyChanges(source, [
        ...changes,
        insertion(target, item.snippet(tag)),
      ]);
    },
    move(id: string, to: string): Edited {
      const { node } = find(id);
      const { node: destination } = find(to);
      if (!byElement.get(node.parent)?.layer.container)
        throw new EditError(
          "not_siblings",
          "Only direct siblings in a container can be reordered.",
        );
      return move(source, node, destination);
    },
    reparent(id: string, to: string, index?: number): Edited {
      const { layer, node } = child(id);
      const parent = find(to);
      if (!parent.layer.container) throw notContainer();
      if (parent.layer.start >= layer.start && parent.layer.end <= layer.end)
        throw new EditError(
          "own_descendant",
          "A layer cannot be moved into itself.",
        );
      // Only elements with a closing tag are containers.
      const destination = parent.node as Pair;
      const target = place(source, destination, index);
      if (destination === node.parent) {
        const siblings = destination.children.filter(isElement);
        const from = siblings.indexOf(node);
        const slot = index ?? siblings.length;
        if (slot === from || slot === from + 1) return unchanged(source);
      } else if (!fits(parent, known(layer))) throw unavailable();
      if (!isSameScope(layer.start, parent.layer.start))
        throw new EditError(
          "different_scope",
          "This layer may use values that do not exist there. Move it in the source.",
        );
      return relocate(source, layer, target, verbatim);
    },
    wrap(id: string, name: string, to = id): Edited {
      const { layer, node, fixed } = find(id);
      const { layer: last, node: other } = find(to);
      if (!fixed) throw shared(layer);
      const run = [node];
      if (other !== node) {
        const children = isPair(node.parent) ? visible(node.parent) : [];
        const ends = [children.indexOf(node), children.indexOf(other)];
        const between = children.slice(
          Math.min(...ends),
          Math.max(...ends) + 1,
        );
        // Never take code along whose ownership is unclear.
        if (ends.includes(-1) || !between.every(isElement))
          throw new EditError(
            "not_siblings",
            "Only elements next to each other can be wrapped together.",
          );
        run.splice(0, 1, ...between);
      }
      const item = paletteItem(name);
      const around = byElement.get(node.parent);
      if (
        !item ||
        !containers.includes(item.component) ||
        !run.every((n) => {
          const inner = byElement.get(n);
          return (
            !inner || !nestingProblem(known(inner.layer), [item.component])
          );
        }) ||
        (around && !fits(around, item.component))
      )
        throw unavailable();
      const { tag, changes } = named(item.component, node);
      const snippet = item.snippet(tag);
      const close = `</${tag}>`;
      // Presets with content of their own have no place for the element.
      if (!snippet.endsWith(">" + close)) throw unavailable();
      const range = {
        start: Math.min(layer.start, last.start),
        end: Math.max(layer.end, last.end),
      };
      return applyChanges(source, [
        ...changes,
        ...surround(
          source,
          range,
          snippet.slice(0, -close.length),
          close,
          verbatim,
        ),
      ]);
    },
    unwrap(id: string): Edited {
      const { layer, node, fixed } = find(id);
      if (!fixed) throw shared(layer);
      if (!layer.container) throw notContainer();
      const content = visible(node as Pair);
      // Where code expects one value, one element has to remain.
      if (
        layer.index === undefined &&
        !(content.length === 1 && isElement(content[0]))
      )
        throw new EditError(
          "not_child",
          "Code expects a single element here. Change it in the source.",
        );
      const around = byElement.get(node.parent);
      if (
        around &&
        !inside(node).every(({ layer }) => fits(around, known(layer)))
      )
        throw unavailable();
      if (!content.length)
        return applyChanges(source, [removal(source, layer)]);
      // White space next to the tags goes away with them.
      const start = content[0].getStart(ast);
      const tail = content.at(-1)!;
      const blank = ts.isJsxText(tail) ? /\s*$/.exec(tail.text)![0].length : 0;
      const end = tail.end - blank;
      return applyChanges(source, [
        { start: layer.start, end: start, text: "" },
        ...reindent(
          source,
          { start, end },
          indentOf(source, layer.start),
          verbatim,
        ),
        { start: end, end: layer.end, text: "" },
      ]);
    },
    retag(id: string, name: string): Edited {
      const { layer, node, tag, specs, fixed } = find(id);
      if (!fixed) throw shared(layer);
      if (!layer.container) throw notContainer();
      // The catalog cannot tell what the properties of any other component mean.
      if (!tag || !known(layer) || !containers.includes(name as ComponentName))
        throw unavailable();
      const next = name as ComponentName;
      if (next === layer.name) return unchanged(source);
      const { children, closingElement } = node as ts.JsxElement;
      const { props } = components[next];
      const attrs = tag.attributes.properties;
      const around = byElement.get(node.parent);
      if (
        (around && !fits(around, next)) ||
        !inside(node).every((l) => !nestingProblem(known(l.layer), [next])) ||
        (!holdsText(next) &&
          children.some((n) => ts.isJsxText(n) && n.text.trim())) ||
        Object.entries(props).some(
          ([key, spec]) =>
            spec.required && !attrs.some((a) => a.name?.getText(ast) === key),
        )
      )
        throw unavailable();
      const { tag: local, changes } = named(next, node);
      const keeps = (field: WireProperty) => {
        const spec = Object.hasOwn(props, field.name)
          ? props[field.name]
          : undefined;
        // Rules for other widths name properties of the old component.
        if (!spec || spec.kind === "breakpoints") return false;
        if (field.locked) return spec.kind === specs.get(field.name)?.kind;
        // Only tracks have parts besides the rules.
        if (field.parts) return "tracks" in spec && !!spec.tracks;
        return valid(spec, field.value);
      };
      attrs.forEach((attr, i) => {
        const field = layer.fields.find(
          (f) => f.name === attr.name?.getText(ast) && f.name !== "content",
        );
        if (!field || keeps(field)) return;
        const start = attr.getStart(ast);
        const previous = i ? attrs[i - 1].end : tag.attributes.pos;
        const commented = source.slice(previous, start).trim();
        changes.push({
          start: commented ? start : previous,
          end: attr.end,
          text: "",
        });
      });
      for (const { tagName } of [tag, closingElement])
        changes.push({
          start: tagName.getStart(ast),
          end: tagName.end,
          text: local,
        });
      return { ...applyChanges(source, changes), renamed: layer.start };
    },
    paste(id: string, text: string, index?: number): Edited {
      const info = find(id);
      const { node } = info;
      if (!info.layer.container) throw notContainer();
      const snippet = readSnippet(text);
      if (!snippet.roots.every((name) => fits(info, name))) throw unavailable();
      const target = place(source, node as Pair, index);
      const changes: Change[] = [];
      const tags = new Map(
        snippet.names.map((name) => {
          const local = named(name, node);
          changes.push(...local.changes);
          return [name, local.tag];
        }),
      );
      return applyChanges(source, [
        ...changes,
        insertion(
          target,
          snippet.print(tags, target.indent, newlineOf(source)),
        ),
      ]);
    },
    duplicate(id: string): Edited {
      const { layer } = child(id);
      return applyChanges(source, [copy(source, layer, renameIds(ids, layer))]);
    },
    remove(id: string): Edited {
      return applyChanges(source, [removal(source, child(id).layer)]);
    },
  };
  function removeAttribute(
    tag: ts.JsxOpeningLikeElement,
    attr: ts.JsxAttribute,
  ): Edited {
    const attrs = tag.attributes.properties;
    const at = attrs.indexOf(attr);
    const range = { start: attr.getStart(ast), end: attr.end };
    const previous = at ? attrs[at - 1].end : tag.attributes.pos;
    // A comment in front of the property stays where it is.
    const commented = source.slice(previous, range.start).trim();
    return applyChanges(source, [
      commented
        ? removal(source, range)
        : { start: previous, end: range.end, text: "" },
    ]);
  }
  return {
    /** What the engines send. */
    wire,
    /** The same with everything the catalog and the source say about it. */
    model: expand(wire, source, { lockParts: false }),
    preview,
    broken,
    operations,
    edit: (id: string, key: string, value: AnyValue, options?: Options) =>
      operations.set(id, key, value, options).source,
    insert: (id: string, name: string, index?: number) =>
      operations.insert(id, name, index).source,
    move: (id: string, to: string) => operations.move(id, to).source,
  };
}
