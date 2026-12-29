import ts from "typescript";
import { createHash } from "node:crypto";
import {
  components,
  containers,
  expand,
  fieldsOf,
  htmlInfo,
  holdsText,
  infoOf,
  moduleOf,
  moduleOfFile,
  htmlProblem,
  nestingProblem,
  swapsOf,
  noProject,
  paletteItem,
  pathFrom,
  relativeTo,
  specifierOf,
  fromOf,
  type ComponentName,
  type LayerScope,
  type Path,
  type Project,
  type ProjectComponent,
  type ScreenNode,
  type PropField,
  type Value as AnyValue,
  type WireLayer,
  type WireModel,
  type WireProperty,
} from "../../../../tooling/catalog";
import { lastOf } from "./array";
import {
  changeClasses,
  isClassName,
  splitClassList,
  type ClassChange,
} from "./classes";
import {
  addAttribute,
  addText,
  attributeName,
  attributesNamed,
  changeAttribute,
  expressionOf,
  literalOf,
} from "./attribute";
import {
  declaredProps,
  defaultsOf,
  inferField,
  isHidden,
  type Like,
  type SourceField,
  insideOf,
} from "./component";
import { changeContent, contentOf, soleText } from "./content";
import { EditError } from "./error";
import { nestingOf, placed as placedIn } from "./nesting";
import { duplicateIds, idsIn, renameIds, renumberIds } from "./ids";
import {
  addProp,
  MARK,
  checkProp,
  dependsOnOthers,
  ownerAround,
  reactType,
  type Added,
  type Prop,
} from "./expose";
import { checkName, componentAround, exportTypes } from "./extract";
import {
  carryImport,
  createImport,
  extendImport,
  importedNames,
  importTypes,
  removeImport,
  removeName,
  usedNames,
} from "./imports";
import {
  startsLine,
  beforeOnLine,
  afterOnLine,
  applyChanges,
  closingOf,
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
  type Placement,
  type Range,
} from "./layout";
import {
  check,
  compare,
  firstPart,
  hasLock,
  insertPart,
  isStructured,
  normal,
  partsOf,
  movePart,
  removePart,
  scalar,
  setPart,
  unsetPart,
} from "./literal";
import { Locals } from "./locals";
import { callAround, placementOf } from "./placement";
import { printLiteral } from "./print";
import { componentsOf, isBlankElement, rootOf } from "./root";
import { analyze, isIntrinsic, isNameTaken, type Declaration } from "./scope";
import { readSnippet } from "./snippet";
import {
  branchOf,
  heldBy,
  move,
  reference,
  exchange,
  reorderableChildren,
  slotsOf,
  spotsOf,
  type Held,
  type NoxImports,
  type Slot,
} from "./structure";
import { Style, type Format } from "./style";
import { word } from "./types";
import { attributeOf, excerpt } from "./text";
import { tidier, type Tidy } from "./tidy";
import { illFormed, valid } from "./value";

export const revision = (code: string) =>
  createHash("sha256").update(code).digest("hex");

const NOX = "@lesomnus/nox";
/** What a command calls the element that the screen shows, which need not be a layer. */
export const ROOT = "root";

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
  /** Opts in to editing all copies of an element that is not fixed. */
  scope?: LayerScope;
  /** The child of another element that it is, or the braces around it. */
  slot?: Slot & { parent: Pair; index: number };
  /** The value of a property of another element that it is. */
  held?: Held & { parent: Element };
  /** Whether its children can be edited, one by one or in all copies. */
  container: boolean;
};
type Options = { path?: Path; scope?: LayerScope };
/** Attributes of HTML that are a text, whatever element has them. */
const isPlainText = (name: string) =>
  /^(id|className|title|alt|href|src|placeholder|name|lang|aria-label|data-.*)$/.test(
    name,
  );
const tagOf = (node: Exclude<Element, ts.JsxFragment>) =>
  ts.isJsxElement(node) ? node.openingElement : node;
/** What an engine says about a property that the catalog does not have. */
const brief = (spec: SourceField): Partial<WireProperty> => ({
  kind: spec.kind,
  ...(spec.like && { like: spec.like }),
  ...(spec.kind === "choice" && { options: spec.options }),
  ...(spec.signed && { signed: true }),
  ...(spec.required && { required: true }),
  ...(spec.slot && { slot: true }),
  ...(spec.default !== undefined
    ? { default: spec.default }
    : spec.coded && { coded: true }),
});
/** Whether elements can be the value of a property. */
const takesElements = (spec: PropField) =>
  spec.kind === "slot" || !!(spec.kind === "text" && spec.slot);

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
export function inspect(
  source: string,
  file = "screen.tsx",
  {
    format,
    project = noProject,
  }: {
    /** The settings of the formatter of the app for this file. */
    format?: Format;
    /** What the app has besides Nox. `file` is then relative to its root. */
    project?: Project;
  } = {},
) {
  const style = new Style(format);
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
  const { declarations, resolve, sharedAt, isSameScope } = analyze(ast);
  /** The component of the app that an import means. */
  const projectOf = (module: string, name: string) => {
    if (!project.components.length) return;
    const path = moduleOf(project, file, module);
    return project.components.find(
      (c) => c.export === name && c.modules.includes(path),
    );
  };
  const here = moduleOfFile(file);
  /** The same for one that this file declares. */
  const localOf = ({ name, scope }: Declaration) =>
    scope.start === 0 && scope.end === ast.end
      ? project.locals?.find((c) => c.name === name && c.modules[0] === here)
      : undefined;
  const lineOf = (at: number) => ast.getLineAndCharacterOfPosition(at).line + 1;

  /** Whether an element is inside an `<svg>`, whose parts mean nothing on their own. */
  function inDrawing(node: ts.Node) {
    for (let n = node.parent; n; n = n.parent)
      if (ts.isJsxElement(n) && n.openingElement.tagName.getText(ast) === "svg")
        return true;
    return false;
  }

  /** What an element with a tag of the catalog, the file or another module is. */
  type Kind = Partial<
    Pick<
      WireLayer,
      | "html"
      | "drawing"
      | "local"
      | "definition"
      | "external"
      | "module"
      | "fragment"
    >
  > & { name: string; declaration?: ts.Node; own?: ProjectComponent };
  function kindOf(node: Element): Kind | undefined {
    if (ts.isJsxFragment(node)) return { name: "Fragment", fragment: true };
    const { tagName: tag } = ts.isJsxElement(node) ? node.openingElement : node;
    const member = ts.isPropertyAccessExpression(tag);
    const object = member ? tag.expression : tag;
    if (!ts.isIdentifier(object)) return;
    if (!member && isIntrinsic(object.text))
      return inDrawing(node)
        ? { name: object.text, html: true, drawing: true }
        : htmlInfo(object.text) && { name: object.text, html: true };
    const declared = resolve(object.text, tag.getStart(ast));
    if (declared)
      return member
        ? undefined
        : {
            name: object.text,
            local: true,
            definition: { line: lineOf(declared.at), start: declared.at },
            declaration: declared.node,
            own: localOf(declared),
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
      own: projectOf(module, name),
    };
  }

  /** The property of the catalog that a type in the source is about. */
  function like({ of, name }: Like): SourceField | undefined {
    let tag: string;
    let fields: Readonly<Record<string, PropField>> | undefined;
    if (typeof of === "string") {
      tag = of;
      fields = htmlInfo(of)?.props;
    } else {
      const [object, member] = ts.isIdentifier(of)
        ? [of, undefined]
        : [of.left, of.right.text];
      const source = ts.isIdentifier(object) && imported.get(object.text);
      if (!source || source.module !== NOX) return;
      if (member !== undefined && source.name !== "*") return;
      tag = member ?? source.name;
      fields = Object.hasOwn(components, tag)
        ? fieldsOf(components[tag as ComponentName])
        : undefined;
    }
    if (!fields || !Object.hasOwn(fields, name)) return;
    // The default applies inside of the component, which can have another.
    const { default: _, coded: __, ...field } = fields[name];
    return { ...field, like: `${tag}.${name}` } as SourceField;
  }
  function specsOf(kind: Kind, tag?: ts.JsxOpeningLikeElement) {
    if (
      kind.fragment ||
      kind.drawing ||
      (kind.html && htmlInfo(kind.name)!.still)
    )
      return new Map<string, SourceField>();
    if (!kind.html && !kind.local && !kind.external)
      return new Map(
        Object.entries(fieldsOf(components[kind.name as ComponentName])),
      );
    const specs = new Map<string, SourceField>(
      kind.html
        ? Object.entries(htmlInfo(kind.name)!.props)
        : kind.own?.fields.map(({ name, ...spec }) => [name, spec]),
    );
    // The types of the app are read some time after the source, which can have more by now.
    if (kind.declaration) {
      for (const [name, spec] of declaredProps(ast, kind.declaration, like)) {
        const known = specs.get(name);
        // The catalog says more about a property than the types of the app do.
        if (!known) specs.set(name, spec);
        else if (spec.like)
          specs.set(name, {
            ...spec,
            ...(known.default !== undefined
              ? { default: known.default }
              : known.coded && { coded: true }),
          });
      }
      for (const [name, value] of defaultsOf(ast, kind.declaration)) {
        const spec = specs.get(name);
        if (spec)
          specs.set(name, {
            ...spec,
            ...(value === undefined ? { coded: true } : { default: value }),
          });
      }
    }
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
      if (spec.kind === "breakpoints" && ts.isObjectLiteralExpression(expr))
        field.single = true;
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

  /** An attribute of HTML says the same with `width="24"` as with `width={24}`. */
  function readNumber(
    field: WireProperty,
    spec: PropField,
    attr?: ts.JsxAttribute,
  ) {
    const text = attr && literalOf(attr);
    if (spec.kind !== "number" || typeof text !== "string") return;
    if (field.locked === undefined || !/^\d+(\.\d+)?$/.test(text)) return;
    if (!valid(spec, Number(text))) return;
    field.value = Number(text);
    delete field.locked;
    delete field.line;
  }

  const infos: Info[] = [];
  const byId = new Map<string, Info>();
  const byElement = new Map<ts.Node, Info>();
  const count = { n: 0, h: 0, x: 0 };
  // Line breaks inside these are part of a value.
  const verbatim: { start: number; end: number }[] = [];
  function add(node: Element, kind: Kind, depth: number, repeated: boolean) {
    const tag = ts.isJsxFragment(node)
      ? undefined
      : ts.isJsxElement(node)
        ? node.openingElement
        : node;
    const start = node.getStart(ast);
    const { declaration, own, name, ...flags } = kind;
    // The types of the app are read some time after the source, which can take more by now.
    const inside = own?.container
      ? "any"
      : own?.text
        ? "text"
        : declaration && insideOf(ast, declaration);
    const foreign = !!(kind.local || kind.external || kind.fragment);
    const html = kind.html && !kind.drawing ? htmlInfo(name) : undefined;
    const attrs = tag?.attributes.properties ?? [];
    const spread = attrs.some((a) => ts.isJsxSpreadAttribute(a));
    const shared = sharedAt(start);
    const fixed = !repeated && !shared && !kind.drawing;
    const scope: LayerScope | undefined = kind.drawing
      ? undefined
      : shared
        ? "definition"
        : repeated
          ? "template"
          : undefined;
    const specs = specsOf(kind, tag);
    // The widest reason wins.
    const everywhere = kind.drawing
      ? "Part of a drawing"
      : shared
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
      tag &&
      !kind.fragment &&
      !kind.drawing &&
      (foreign || (html ? html.text : holdsText(name)))
        ? contentOf(
            source,
            node,
            foreign
              ? inside === "text"
              : !html && infoOf(name)?.slots.children?.accepts !== "any",
            (child) => !!kindOf(child),
            lineOf,
          )
        : undefined;
    for (const field of content?.fields ?? []) fields.push(lock(field, false));
    for (const [key, spec] of specs) {
      const [attr, second] = tag ? attributesNamed(tag, key) : [];
      if (!attr && !foreign) continue;
      const field = attr ? read(key, spec, attr) : { name: key };
      if (html) readNumber(field, spec, attr);
      const alien = foreign || (html && !Object.hasOwn(html.props, key));
      if (second) {
        field.locked = "Duplicate attribute";
        field.line = lineOf(second.getStart(ast));
      }
      fields.push(lock({ ...(alien && brief(spec)), ...field }, true));
    }
    const label = labelOf(content?.label, fields);
    const slot = slots.get(node);
    const held = holders.get(node);
    const children = isPair(node) ? node.children : [];
    const container =
      (!!kind.fragment ||
        (foreign
          ? inside === "any" || children.some(isElement)
          : html
            ? // A line of text has places as soon as something stands among the text.
              html.container || (html.text && children.some(isElement))
            : kind.drawing
              ? false
              : containers.includes(name as ComponentName))) &&
      !attrs.some(
        (a) => ts.isJsxSpreadAttribute(a) || attributeName(a) === "children",
      );
    const removable = !slot && !held && !!branchOf(node);
    const placed = {
      ...(held && { prop: held.prop }),
      ...(slot && { index: slot.index }),
      ...(removable && { removable }),
    };
    const letter = foreign ? "x" : kind.html ? "h" : "n";
    const id = `${letter}${count[letter]++}`;
    const layer: WireLayer = {
      id,
      name,
      ...flags,
      ...(own && { project: own.id }),
      line: lineOf(start),
      start,
      end: node.end,
      openingEnd: ts.isJsxFragment(node) ? node.openingFragment.end : tag!.end,
      depth,
      ...(fixed && placed),
      ...(fixed && isElement(node.parent)
        ? undefined
        : {
            placement: kind.drawing
              ? {
                  by: "drawing",
                  reason: "Part of a drawing",
                  line: lineOf(start),
                }
              : shared
                ? {
                    by: "component",
                    reason: `Inside ${shared.name}, which is used more than once (line ${lineOf(shared.at)})`,
                    line: lineOf(shared.at),
                  }
                : repeated
                  ? callAround(node)
                  : placementOf(node),
          }),
      container: fixed && container,
      ...(label && { label }),
      ...(everywhere && !kind.fragment && { locked: everywhere }),
      ...(scope && !spread && !kind.fragment && { scope }),
      ...(repeated && { repeated }),
      ...(scope &&
        (slot || held || removable || container) && {
          scoped: {
            scope,
            ...placed,
            ...(container && { container }),
            ...((slot ?? held)?.list && { list: true }),
          },
        }),
      fields,
    };
    const info: Info = {
      ...{ layer, node, tag, specs, fixed, scope },
      ...{ slot, held, container },
    };
    infos.push(info);
    byId.set(id, info);
    byElement.set(node, info);
  }
  const slots = new Map<Element, NonNullable<Info["slot"]>>();
  const holders = new Map<Element, NonNullable<Info["held"]>>();
  function visit(node: ts.Node, depth = 0, repeated = false) {
    if (ts.isStringLiteral(node) || ts.isTemplateLiteralToken(node))
      verbatim.push({ start: node.getStart(ast), end: node.end });
    if (isElement(node)) {
      if (isPair(node))
        spotsOf(node).forEach(({ slot }, index) => {
          if (slot) slots.set(slot.element, { ...slot, parent: node, index });
        });
      if (!ts.isJsxFragment(node))
        for (const attr of tagOf(node).attributes.properties) {
          const held = heldBy(attr);
          if (held) holders.set(held.element, { ...held, parent: node });
        }
      const kind = kindOf(node);
      if (kind) add(node, kind, depth++, repeated);
    }
    ts.forEachChild(node, (child) =>
      visit(child, depth, repeated || ts.isCallExpression(node)),
    );
  }
  if (!broken) visit(ast);
  // Only expose direct siblings the source rewriter can move safely.
  for (const { layer, node, container } of infos) {
    if (!container) continue;
    const spots = reorderableChildren(node);
    const group = spots.flatMap(
      ({ slot }) => (slot && byElement.get(slot.element)) ?? [],
    );
    if (group.length > 1 || spots.some(({ slot }) => !slot))
      for (const item of group) {
        // The list as a whole changes places, whatever repeats what is in it.
        const target = item.fixed ? item.layer : item.layer.scoped;
        if (target) target.reorderGroup = layer.id;
      }
  }
  const ids = broken ? [] : idsIn(ast);
  const problems = duplicateIds(
    ids,
    lineOf,
    (at) =>
      lastOf(infos, ({ layer }) => layer.start <= at && at < layer.end)?.layer
        .id,
  );
  const root = broken ? undefined : rootOf(ast);
  const isEmpty =
    !!root &&
    ("nothing" in root ||
      (isBlankElement(root.element) &&
        !(
          byElement.has(root.element) &&
          !byElement.get(root.element)!.layer.fragment
        )));
  const parts = broken ? [] : componentsOf(ast, declarations);
  const wire: WireModel = {
    version: 2,
    revision: revision(source),
    file,
    layers: infos.map((i) => i.layer),
    ...(isEmpty && { empty: true }),
    ...(problems.length && { problems }),
    ...(parts.length && { components: parts }),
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
  /** The names of Nox components that are imported as they are, and what else uses them. */
  const own = () => {
    const used = usedNames(ast);
    const specifiers = ast.statements.flatMap((s) => {
      if (!ts.isImportDeclaration(s) || s.importClause?.isTypeOnly) return [];
      const { importClause, moduleSpecifier } = s;
      const bindings = importClause?.namedBindings;
      const names =
        bindings && ts.isNamedImports(bindings) ? bindings : undefined;
      if (!names || (moduleSpecifier as ts.StringLiteral).text !== NOX)
        return [];
      return names.elements.filter(
        (e) =>
          !e.isTypeOnly &&
          !e.propertyName &&
          Object.hasOwn(components, e.name.text),
      );
    });
    return specifiers.map((specifier) => ({
      name: specifier.name.text,
      used: used.has(specifier.name.text),
      specifier,
    }));
  };
  let tidied: Tidy | undefined;
  const tidy = () => (tidied ??= tidier(ast, verbatim, style));
  const apply = (node: Element, change: Change | undefined): Edited =>
    change
      ? {
          ...applyChanges(source, [change]),
          touched: [node.getStart(ast)],
        }
      : unchanged(source);
  /** Puts new source at a place next to other changes. */
  function put(
    parent: Element | undefined,
    target: Placement,
    text: string,
    changes: readonly Change[],
  ): Edited {
    const edited = applyChanges(source, [...changes, insertion(target, text)]);
    const start = shift(changes, target.start) + target.before.length;
    return {
      ...edited,
      touched: parent ? [parent.getStart(ast)] : [],
      fresh: { start, end: start + text.length },
    };
  }
  /** Where a position is after changes in front of it. */
  const shift = (changes: readonly Change[], at: number) =>
    changes.reduce(
      (to, c) => (c.end <= at ? to + c.text.length - (c.end - c.start) : to),
      at,
    );

  const notContainer = () =>
    new EditError("not_container", "Choose a container.");
  const unavailable = (reason = "This component cannot be added here.") =>
    new EditError("unavailable_component", reason);
  /** Why a layer has to stay as it is, and what can be done instead. */
  function because({ placement }: WireLayer) {
    const { by, reason } = placement ?? {};
    if (by === "root")
      return `${reason}, so nothing can be next to it. Put a container around it first.`;
    if (by === "prop")
      return "This is a property of the layer around it. Select that one to change it.";
    return `${reason ?? "Code renders this layer more than once"}. Change it in the source.`;
  }
  const shared = (layer: WireLayer) =>
    new EditError("shared_node", because(layer));
  /** The names that components have in this file, and what they need to be imported. */
  function named(names: readonly ComponentName[], near: Element | number) {
    const at = typeof near === "number" ? near : near.getStart(ast);
    const all = names.map((name) =>
      reference(ast, name, imports, (local) => !!resolve(local, at)),
    );
    const missing = all.flatMap((r) => r.missing ?? []);
    return {
      tags: all.map((r) => r.tag),
      changes: missing.length
        ? [
            imports.extendable
              ? extendImport(source, imports.extendable, missing, style)
              : createImport(ast, NOX, missing, style),
          ]
        : [],
    };
  }
  /** The same for a component of the app. */
  function namedOwn(item: ProjectComponent, near: Element | number) {
    const at = typeof near === "number" ? near : near.getStart(ast);
    // A file does not import itself.
    const declared = item.modules.includes(here) && resolve(item.name, at);
    if (declared && declared.scope.end === ast.end)
      return { tag: item.name, changes: [] };
    for (const [local, { module, name }] of imported) {
      if (resolve(local, at)) continue;
      if (projectOf(module, name) === item) return { tag: local, changes: [] };
      if (name === "*" && projectOf(module, item.export) === item)
        return { tag: `${local}.${item.export}`, changes: [] };
    }
    let tag = item.name;
    for (let n = 2; isNameTaken(ast, tag); n++) tag = `${item.name}${n}`;
    const single = item.export === "default";
    const name = tag === item.export ? tag : `${item.export} as ${tag}`;
    const all = ast.statements.filter(ts.isImportDeclaration);
    const moduleIn = (s: ts.ImportDeclaration) =>
      ts.isStringLiteral(s.moduleSpecifier) ? s.moduleSpecifier.text : "";
    const [same] = all.flatMap((s) => {
      const { importClause } = s;
      const names = importClause?.namedBindings;
      return !single &&
        !importClause?.isTypeOnly &&
        projectOf(moduleIn(s), item.export) === item &&
        names &&
        ts.isNamedImports(names) &&
        names.elements.length
        ? [names]
        : [];
    });
    if (same)
      return { tag, changes: [extendImport(source, same, [name], style)] };
    const module = specifierOf(project, file, item.from, all.map(moduleIn));
    const names = single ? tag : [name];
    return { tag, changes: [createImport(ast, module, names, style)] };
  }
  /** How this file names one in its directory, and that one this file. */
  function neighbor(path: string, from = file) {
    const used = ast.statements.flatMap((s) =>
      ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier)
        ? [s.moduleSpecifier.text]
        : [],
    );
    return specifierOf(project, from, fromOf(project, path, used), used);
  }
  /** The layers directly inside an element, without those that code puts there. */
  const inside = (node: Element) =>
    slotsOf(node).flatMap((slot) => byElement.get(slot.element) ?? []);
  /** The layer around an element, if it is a child of one. */
  const aroundOf = (info: Info) => info.slot && byElement.get(info.slot.parent);
  /** The elements in a range, which move with it. */
  const startsIn = ({ start, end }: Range = { start: 0, end: 0 }) =>
    tidy().starts.filter((at) => start <= at && at < end);
  /** The children that are not blank text. */
  const visible = (node: Pair) =>
    node.children.filter((n) => !ts.isJsxText(n) || n.text.trim());
  /** An element and its siblings up to another one. */
  function runOf(node: Element, last: Element): Element[] {
    if (last === node) return [node];
    const { parent } = node;
    const children = isPair(parent) ? visible(parent) : [];
    const ends = [children.indexOf(node), children.indexOf(last)];
    const between = children.slice(Math.min(...ends), Math.max(...ends) + 1);
    // Never take code along whose ownership is unclear.
    if (ends.includes(-1) || !between.every(isElement))
      throw new EditError(
        "not_siblings",
        "Only elements next to each other can become one.",
      );
    return between;
  }
  /** What is between two siblings and both of them, with the code that decides about them. */
  function stretchOf(node: Element, last: Element): Range {
    if (last === node) return { start: node.getStart(ast), end: node.end };
    const [one, two] = [node, last].map((n) => slots.get(n));
    if (!one || !two || one.parent !== two.parent)
      throw new EditError(
        "not_siblings",
        "Select elements that are next to each other.",
      );
    if (one.list || two.list)
      throw new EditError(
        "not_siblings",
        "One of these elements is there for every item of a list. Select only that one, or the element around them.",
      );
    const [first, final] = one.start <= two.start ? [one, two] : [two, one];
    return { start: first.start, end: final.end };
  }
  /** The `key` of an element with the space in front of it. */
  function keyOf(node: Element): Change | undefined {
    if (ts.isJsxFragment(node)) return;
    const tag = ts.isJsxElement(node) ? node.openingElement : node;
    const attrs = tag.attributes.properties;
    const at = attrs.findIndex((a) => attributeName(a) === "key");
    if (at < 0) return;
    const start = at ? attrs[at - 1].end : tag.attributes.pos;
    const { end } = attrs[at];
    const blank = !source.slice(start, attrs[at].getStart(ast)).trim();
    return blank
      ? { start, end, text: " " + attrs[at].getText(ast) }
      : undefined;
  }
  const isOpen = (info: Info, scope?: LayerScope) =>
    info.fixed || (!!info.scope && info.scope === scope);
  /** A layer in one place, or one whose copies the command wants to change. */
  function open(id: string, scope?: LayerScope) {
    const found = find(id);
    if (!isOpen(found, scope)) throw shared(found.layer);
    return found;
  }
  /** What moves with an element that can leave its place, and what goes away there. */
  function movable(id: string, scope?: LayerScope) {
    const { slot, held, layer, tag } = open(id, scope);
    if (!slot && !held) throw new EditError("not_child", because(layer));
    if (!held)
      return {
        layer,
        tag,
        parent: slot!.parent as Element,
        range: { start: slot!.start, end: slot!.end },
        cut: removal(source, slot!),
        braces: !isElement(slot!.node),
        slot,
      };
    const owner = tagOf(held.parent as ts.JsxElement);
    const spec = byElement.get(held.parent)?.specs.get(held.prop);
    if (spec?.required) throw refuse("required_property");
    const attr = owner.attributes.properties.find(
      (a) => a.getStart(ast) === held.range.start,
    )!;
    return {
      layer,
      tag,
      parent: held.parent,
      range: held.value,
      cut: attributeRemoval(owner, attr),
      braces: false,
      // Between tags, code needs the braces that a property has anyway.
      code: !held.alone,
      slot,
    };
  }
  /** An element that can leave its place without changing the code around it. */
  function child(id: string, scope?: LayerScope) {
    const { slot, ...found } = open(id, scope);
    if (!slot) throw new EditError("not_child", because(found.layer));
    return { ...found, slot };
  }
  /** `names` is what becomes a part of it, if that is new. */
  function container(
    id: string,
    scope?: LayerScope,
    names?: readonly string[],
  ) {
    const found = find(id);
    const takes = found.container || (names && isLineFor(found.layer, names));
    if (!takes || !isOpen(found, scope)) throw notContainer();
    return found;
  }
  /** Whether a layer is a line of text that something can be in, such as a line break. */
  function isLineFor(layer: WireLayer, names: readonly string[]) {
    const line = htmlInfo(known(layer));
    return (
      !!line?.text &&
      !line.container &&
      names.every((name) => htmlInfo(name)?.is.includes("phrasing"))
    );
  }
  /** Where a new child goes: inside a layer, in a property of it, or in what the screen shows. */
  function placeIn(
    id: string,
    {
      index,
      scope,
      slot,
    }: { index?: number; scope?: LayerScope; slot?: string },
    names: readonly string[],
    nodes: readonly ScreenNode[] = names.map((name) => ({ name })),
  ) {
    const inside = (node: Element, info: Info | undefined) => {
      allow(nodes, (node) => problemIn(info, node));
      const target = place(source, node, spotsOf(node), index, style);
      return {
        target,
        parent: node as Element | undefined,
        holder: info?.layer.name,
      };
    };
    if (slot !== undefined) {
      const { info, target } = opening(id, slot, scope);
      allow(nodes, (node) => problemIn(info, node, slot));
      return {
        target,
        parent: info.node as Element | undefined,
        holder: info.layer.name as string | undefined,
      };
    }
    if (id !== ROOT) {
      const info = container(id, scope, names);
      return inside(info.node, info);
    }
    if (broken) find(id);
    if (!root)
      throw new EditError(
        "no_root",
        "Studio cannot tell what this screen shows. Return an element from its component in the source.",
      );
    const blank =
      "nothing" in root
        ? root.nothing
        : ts.isJsxFragment(root.element) && isBlankElement(root.element)
          ? { start: root.element.getStart(ast), end: root.element.end }
          : undefined;
    if (!blank) {
      const { element } = root as { element: Element };
      const info = byElement.get(element);
      if (info) container(info.layer.id, scope);
      return inside(element, info);
    }
    if (index)
      throw new EditError("invalid_index", "This position does not exist.");
    allow(nodes, (node) => problemIn(undefined, node));
    const target: Placement = {
      ...blank,
      indent: indentOf(source, blank.start),
      before: "",
      after: "",
    };
    return { target, parent: undefined, holder: undefined };
  }
  /** Refuses a place that cannot get anything, whatever it is. */
  function reach(id: string, scope?: LayerScope, slot?: string) {
    if (slot !== undefined) opening(id, slot, scope);
    else if (id !== ROOT) container(id, scope);
  }
  /** The catalog name or the tag of a layer. The name of any other component means nothing to the catalog. */
  const known = (layer: WireLayer | undefined) =>
    !layer || layer.drawing || layer.local || layer.external || layer.fragment
      ? ""
      : layer.name;
  /** The same for the rules, with what HTML has to know about it. */
  const placed = (layer: WireLayer | undefined) => placedIn(layer, project);
  type Refused = (node: ScreenNode) => string | undefined;
  /** Throws the first reason that there is. */
  function allow(nodes: readonly ScreenNode[], problem: Refused) {
    for (const node of nodes) {
      const reason = problem(node);
      if (reason !== undefined) throw unavailable(reason || undefined);
    }
  }
  /**
   * Why a layer cannot hold a component, or nothing if it can. The reason is empty if it is not one
   * of HTML. A fragment holds what the layer around it does.
   */
  function problemIn(
    parent: Info | undefined,
    node: ScreenNode,
    slot?: string,
  ): string | undefined {
    if (!slot && parent?.layer.fragment) return problemAt(parent, node, true);
    // What the catalog does not know can be an icon as well as anything else.
    if (slot && (!node.name || htmlInfo(node.name))) return;
    const path = [placed(parent?.layer)];
    if (!nestingProblem(node, path, slot)) return;
    return htmlProblem(node, path, slot) ?? "";
  }
  /** The same for the place of a layer. `always` also where code decides that. */
  function problemAt(
    { slot, held }: Info,
    node: ScreenNode,
    always = false,
  ): string | undefined {
    const parent = slot ?? held;
    if (!parent) return always ? problemIn(undefined, node) : undefined;
    const around = byElement.get(parent.parent);
    return !around && !always ? undefined : problemIn(around, node, held?.prop);
  }
  /** Why an element cannot be directly inside of another one. */
  const holding =
    (name: string): Refused =>
    (node) =>
      nestingProblem(node, [name])
        ? (htmlProblem(node, [{ name }]) ?? "")
        : undefined;
  /** Where a property of a layer can take an element, and the change that puts it there. */
  function opening(id: string, name: string, scope?: LayerScope) {
    const info = open(id, scope);
    const { tag, specs, layer } = info;
    const spec = specs.get(name);
    if (!tag || layer.html || !spec) throw refuse("unknown_property");
    const [attr, second] = attributesNamed(tag, name);
    const inside = attr && heldBy(attr);
    if (!takesElements(spec) && !inside) throw refuse("unknown_property");
    const spread = tag.attributes.properties.some(ts.isJsxSpreadAttribute);
    if (spread || second) throw refuse("locked_property");
    const value = attr && literalOf(attr);
    const nothing =
      !!attr &&
      ["null", "undefined", "false"].includes(
        expressionOf(attr)?.getText(ast) ?? "",
      );
    if (attr && !inside && !nothing && typeof value !== "string")
      throw refuse("locked_property");
    const mark = "\0";
    const { start, end, text } = attr
      ? {
          start: attr.name.end,
          end: attr.end,
          text: `={${mark}}`,
        }
      : addText(source, tag, name, `${name}={${mark}}`, []);
    const [before, after] = text.split(mark);
    const indent = indentOf(source, start);
    const target: Placement = { start, end, indent, before, after };
    return { info, target, empty: !attr || nothing };
  }
  /** The cells of a new row, as many as another row of the same table has. */
  function cellsFor(row: string, section?: Element): ComponentName[] {
    const info = section && byElement.get(section);
    if (!info || (row !== "TableRow" && row !== "tr")) return [];
    const kinds = row === "tr" ? ["th", "td"] : ["TableHead", "TableCell"];
    const isHead = ["TableHeader", "thead"].includes(known(info.layer));
    const rowsIn = ({ node }: Info) =>
      inside(node).filter(({ layer }) => known(layer) === row);
    const own = rowsIn(info);
    const table = aroundOf(info);
    const others =
      table && ["Table", "table"].includes(known(table.layer))
        ? inside(table.node).flatMap(rowsIn)
        : [];
    for (const other of [...own, ...others]) {
      const { node } = other;
      const slots = slotsOf(node);
      if (!slots.length) continue;
      // Code decides how many there are.
      if (
        slots.some((s) => s.list) ||
        visible(node as Pair).length > slots.length
      )
        return [];
      return slots.flatMap(({ element }) => {
        const cell = byElement.get(element)?.layer;
        const name = known(cell);
        const span = cell?.fields.find((f) => f.name === "colSpan")?.value;
        const count = typeof span === "number" ? Math.min(span, 100) : 1;
        const kind =
          own.includes(other) && kinds.includes(name)
            ? name
            : kinds[isHead ? 0 : 1];
        return Array<ComponentName>(Math.max(1, Math.floor(count))).fill(
          kind as ComponentName,
        );
      });
    }
    return [];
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
        const [step] = path;
        if (
          !attr &&
          (spec.kind === "style" || spec.kind === "object") &&
          path.length === 1 &&
          typeof step === "string"
        ) {
          const style = normal(spec, { [step]: value } as AnyValue);
          check(spec, style);
          return apply(
            node,
            addAttribute(source, tag, key, style, [...specs.keys()]),
          );
        }
        if (!attr || !structure) throw refuse("invalid_path");
        return apply(node, setPart(source, spec, structure, path, value));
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
        return apply(
          node,
          changeContent(source, node as ts.JsxElement, key, value, style),
        );
      }
      if (attr && field?.value === value) return unchanged(source);
      value = normal(spec, value);
      check(spec, value);
      if (structure && compare(spec, structure, value))
        return unchanged(source);
      if (!attr)
        return apply(
          node,
          addAttribute(source, tag, key, value, [...specs.keys()]),
        );
      if (field?.value === value) return unchanged(source);
      return apply(node, changeAttribute(source, attr, value));
    },
    unset(id: string, key: string, { path, scope }: Options = {}): Edited {
      const { node, tag, spec, attr, structure, specs } = property(
        id,
        key,
        scope,
      );
      if (path?.length) {
        if (!structure) throw refuse("invalid_path");
        const change = unsetPart(source, spec, structure, path);
        // An empty style says nothing.
        return change &&
          attr &&
          partsOf(spec, structure).length === 1 &&
          spec.kind === "style"
          ? removeAttribute(node, tag, attr)
          : apply(node, change);
      }
      if (spec.required || !specs.has(key)) throw refuse("required_property");
      if (!attr) return unchanged(source);
      if (structure && partsOf(spec, structure).some(hasLock))
        throw refuse("locked_property");
      return removeAttribute(node, tag, attr);
    },
    /** Changes some classes and leaves the others. Code that chooses between classes is not touched. */
    classes(id: string, change: ClassChange, scope?: LayerScope): Edited {
      const { field, attr } = property(id, "className", scope);
      if (![change.add ?? [], change.remove ?? []].flat().every(isClassName))
        throw new EditError(
          "invalid_value",
          "This value is not allowed for the property.",
        );
      const text = attr ? field?.value : "";
      if (typeof text !== "string") throw refuse("locked_property");
      const now = splitClassList(text);
      const next = changeClasses(now, change);
      if (next.join(" ") === now.join(" ")) return unchanged(source);
      return next.length
        ? operations.set(id, "className", next.join(" "), { scope })
        : operations.unset(id, "className", { scope });
    },
    list(
      id: string,
      key: string,
      change:
        | { op: "insert"; index?: number; value: AnyValue }
        | { op: "remove"; index: number }
        | { op: "move"; index: number; to: number },
      { path = [], scope }: Options = {},
    ): Edited {
      const { node, tag, spec, attr, structure, specs } = property(
        id,
        key,
        scope,
      );
      if (!structure) {
        const takesList =
          spec.kind === "breakpoints" ||
          spec.kind === "list" ||
          ("tracks" in spec && spec.tracks);
        if (attr || path.length || change.op !== "insert" || !takesList)
          throw refuse("invalid_path");
        if (change.index)
          throw new EditError("invalid_index", "This position does not exist.");
        const value = firstPart(spec, change.value);
        return apply(
          node,
          addAttribute(source, tag, key, value, [...specs.keys()]),
        );
      }
      if (change.op === "insert")
        return apply(
          node,
          insertPart(source, spec, structure, path, change.index, change.value),
        );
      if (change.op === "move")
        return apply(
          node,
          movePart(source, spec, structure, path, change.index, change.to),
        );
      const removed = removePart(source, spec, structure, path, change.index);
      if (removed || path.length) return apply(node, removed);
      if (spec.required) throw refuse("required_property");
      return removeAttribute(node, tag, attr!);
    },
    insert(
      id: string,
      name: string,
      index?: number,
      scope?: LayerScope,
      slot?: string,
    ): Edited {
      const preset = (c: ProjectComponent) =>
        c.presets?.find((p) => p.id === name);
      const own = project.components.find((c) => c.id === name || preset(c));
      if (own) {
        const { target, parent, holder } = placeIn(
          id,
          { index, scope, slot },
          [],
          [{ name: "", title: own.name, root: own.root }],
        );
        if (own.parents && !own.parents.includes(holder ?? ""))
          throw unavailable();
        const { tag, changes } = namedOwn(own, parent ?? target.start);
        const code = (preset(own) ?? own).template.replaceAll("{tag}", tag);
        return put(parent, target, code, changes);
      }
      const item = paletteItem(name);
      const plain = item ? undefined : htmlInfo(name)?.template;
      if (!item && !plain) {
        reach(id, scope, slot);
        throw unavailable();
      }
      const component = item?.component ?? name;
      const { target, parent } = placeIn(id, { index, scope, slot }, [
        component,
      ]);
      const cells = slot === undefined ? cellsFor(component, parent) : [];
      if (!item) {
        const code = cells.map((cell) => htmlInfo(cell)!.template).join("");
        return put(parent, target, code ? `<tr>${code}</tr>` : plain!, []);
      }
      if (cells.length) {
        const kinds = [...new Set(cells)];
        const { tags, changes } = named(
          [item.component, ...kinds],
          parent ?? target.start,
        );
        const [tag, ...others] = tags;
        const code = cells.map((cell) =>
          paletteItem(cell)!.snippet(others[kinds.indexOf(cell)]),
        );
        const text = `${item.snippet(tag).replace(/ \/>$/, ">")}${code.join("")}</${tag}>`;
        return put(parent, target, text, changes);
      }
      const starter = item.starter
        ? readSnippet(item.starter, true)
        : undefined;
      const names = [item.component, ...(starter?.names ?? [])];
      const { tags, changes } = named(names, parent ?? target.start);
      let code = item.snippet(tags[0]);
      if (starter) {
        const newline = newlineOf(source);
        const inner = target.indent + style.deeper(target.indent, source);
        const map = new Map(
          starter.names.map((name, i) => [name, tags[i + 1]]),
        );
        code = `${code.replace(/ \/>$/, ">")}${newline}${inner}${starter.print(map, inner, newline)}${newline}${target.indent}</${tags[0]}>`;
      }
      return put(parent, target, code, changes);
    },
    move(id: string, to: string, scope?: LayerScope): Edited {
      const info = find(id);
      const { node: destination } = find(to);
      const around = aroundOf(info);
      if (!info.slot || !around?.container || !isOpen(around, scope))
        throw new EditError(
          "not_siblings",
          "Only direct siblings in a container can be reordered.",
        );
      return {
        ...move(source, info.slot.parent, info.node, destination),
        touched: [info.slot.parent.getStart(ast)],
      };
    },
    reparent(
      id: string,
      to: string,
      index?: number,
      scope?: LayerScope,
      into?: string,
    ): Edited {
      const moving = movable(id, scope);
      const { layer, slot, range } = moving;
      const opened = into === undefined ? undefined : opening(to, into, scope);
      const tag = known(layer);
      const parent =
        opened?.info ?? container(to, scope, tag ? [tag] : undefined);
      const at = parent.layer.start;
      if (at >= range.start && at < range.end)
        throw new EditError(
          "own_descendant",
          "A layer cannot be moved into itself.",
        );
      const siblings = spotsOf(parent.node);
      const target =
        opened?.target ?? place(source, parent.node, siblings, index, style);
      if (opened) {
        const now = layer.prop ?? layer.scoped?.prop;
        if (moving.parent === parent.node && now === into)
          return unchanged(source);
        if (!opened.empty)
          throw new EditError(
            "occupied_slot",
            "Something is in this place already. Remove or replace it first.",
          );
        allow([placed(layer)], (node) => problemIn(parent, node, into));
      } else if (slot && parent.node === slot.parent) {
        const to = index ?? siblings.length;
        if (to === slot.index || to === slot.index + 1)
          return unchanged(source);
        // The spaces next to a text stay where they are.
        const group = reorderableChildren(slot.parent);
        if (group.some(({ slot }) => !slot))
          return {
            ...exchange(
              source,
              group,
              slot.index,
              to > slot.index ? to - 1 : to,
            ),
            touched: [at],
          };
      } else allow([placed(layer)], (node) => problemIn(parent, node));
      if (!isSameScope(range.start, at))
        throw new EditError(
          "different_scope",
          "This layer may use values that do not exist there. Move it in the source.",
        );
      if (opened && moving.braces) {
        // The braces around the code become those of the property.
        target.before = target.before.slice(0, -1);
        target.after = target.after.slice(1);
      } else if (!opened && moving.code) {
        target.before += "{";
        target.after = "}" + target.after;
      }
      return {
        ...relocate(source, range, target, verbatim, moving.cut),
        touched: [moving.parent.getStart(ast), at, ...startsIn(range)],
      };
    },
    wrap(
      id: string,
      name: string,
      to: string = id,
      scope?: LayerScope,
      text?: string,
    ): Edited {
      const last = find(to).node;
      const info = open(id, scope);
      const { node } = info;
      const { parent } = node;
      const run = runOf(node, last);
      const item = paletteItem(name);
      // An element of HTML that begins empty.
      const html = item ? undefined : htmlInfo(name);
      if (item ? !containers.includes(item.component) : !html?.container)
        throw unavailable();
      const component = item?.component ?? name;
      allow(
        run.flatMap((n) => byElement.get(n)?.layer ?? []).map(placed),
        holding(component),
      );
      allow([{ name: component }], (node) => problemAt(info, node));
      const { tags, changes } = item
        ? named([item.component], node)
        : { tags: [name], changes: [] };
      let snippet = item?.snippet(tags[0]) ?? html?.template ?? "";
      if (text !== undefined) {
        const given = readSnippet(text);
        if (given.roots.join() !== component)
          throw new EditError(
            "invalid_snippet",
            "Only Nox components and plain HTML with fixed properties can be pasted.",
          );
        const names = new Map(
          given.names.map((name) => [name, named([name], node).tags[0]]),
        );
        snippet = given.print(names, "", newlineOf(source));
      }
      // Presets with content of their own have no place for the element.
      if (!snippet.endsWith(" />")) throw unavailable();
      const range = { start: run[0].getStart(ast), end: run.at(-1)!.end };
      const start = shift(changes, range.start);
      // The outermost element of an item is the one React looks for a key on.
      const key = run.length > 1 ? undefined : keyOf(node);
      return {
        ...applyChanges(source, [
          ...changes,
          ...surround(
            source,
            range,
            snippet
              .slice(0, -" />".length)
              .replace(/^<\S+/, (tag) => tag + (key?.text ?? "")) + ">",
            `</${tags[0]}>`,
            verbatim,
            style,
          ),
          ...(key ? [{ ...key, text: "" }] : []),
        ]),
        touched: [
          ...tidy().around(range.start),
          ...(isElement(parent) ? [parent.getStart(ast)] : []),
          ...startsIn(range),
        ],
        fresh: { start, end: start + 1 },
      };
    },
    extract(
      id: string,
      name: string,
      {
        to = id,
        module,
        scope,
        exported = false,
      }: {
        to?: string;
        module?: string;
        scope?: LayerScope;
        /** For the code of a file of its own. */
        exported?: boolean;
      } = {},
    ): Edited {
      const last = find(to).node;
      const info = open(id, scope);
      const { node } = info;
      const range = stretchOf(node, last);
      checkName(ast, name, file, module);
      allow([{ name: "" }], (node) => problemAt(info, node));
      const several = last !== node;
      // The instance is the one React looks for a key on now.
      const key = several ? undefined : keyOf(node);
      const locals = new Locals(ast, style.quoted);
      const { props, moved, types } = locals.needs(
        range,
        key,
        exported || module !== undefined,
      );
      /** The code of a prop on the lines of the instance. */
      const given = ({ name, value }: (typeof props)[number]) => {
        const own = moved.find((m) => m.name === name)?.range;
        if (!own) return ` ${name}={${value}}`;
        const to = indentOf(source, range.start);
        const changes = reindent(source, own, to, verbatim);
        const text = applyChanges(source, changes).source;
        const end = own.end + text.length - source.length;
        return ` ${name}={${text.slice(own.start, end)}}`;
      };
      const instance = `<${name}${key?.text ?? ""}${props.map(given).join("")} />`;
      const { parent } = node;
      const touched = [
        ...tidy().around(range.start),
        ...(isElement(parent) ? [parent.getStart(ast)] : []),
        ...startsIn(range),
      ];
      const cut: Change = { ...range, text: instance };
      if (module !== undefined) {
        const changes = [
          cut,
          createImport(
            ast,
            neighbor(pathFrom(file, `${module}.tsx`)),
            [name],
            style,
          ),
          ...exportTypes(ast, types, style),
        ];
        const start = shift(changes.slice(1), range.start);
        return {
          ...applyChanges(source, changes),
          touched,
          fresh: { start, end: start + 1 },
        };
      }
      const statement = ast.statements.find((s) => range.start < s.end)!;
      const rest = afterOnLine(source, statement.end).replace(/\r$/, "");
      const free = /^[ \t]*(\/\/.*)?$/.test(rest);
      const at = statement.end + (free ? rest.length : 0);
      const newline = newlineOf(source);
      const lines = source.slice(range.start, range.end).includes("\n");
      const { before, after, indent } = componentAround(
        ast,
        name,
        props,
        { several, lines, exported },
        style,
      );
      const inner = applyChanges(source, [
        ...reindent(source, range, indent, verbatim).filter((c) =>
          [...(key ? [key] : []), ...moved.map((m) => m.range)].every(
            (own) => c.end <= own.start || own.end <= c.start,
          ),
        ),
        ...(key ? [{ ...key, text: "" }] : []),
        ...moved.map(({ range, name }) => ({ ...range, text: name })),
      ]);
      const end = range.end + inner.source.length - source.length;
      const text = inner.source.slice(range.start, end);
      const lead = newline + newline + before;
      const edited = applyChanges(source, [
        cut,
        {
          start: at,
          end: at,
          text: lead + text + after + (free ? "" : newline),
        },
      ]);
      const start =
        at + instance.length - (range.end - range.start) + lead.length;
      return {
        source: edited.source,
        locate(at) {
          if (at < range.start || range.end <= at) return edited.locate(at);
          const to = inner.locate(at);
          return to === undefined ? undefined : start + to - range.start;
        },
        touched,
        fresh: { start: range.start, end: range.start + 1 },
        ...(several && { added: [start - (newline + indent).length - 2] }),
      };
    },
    /** Makes a value of an element, or what is inside of it, a property of the component around it. */
    expose(
      id: string,
      name: string,
      as: string,
      { scope }: Pick<Options, "scope"> = {},
    ): Edited {
      if (name === "children") return exposeChildren(id, as, scope);
      checkProp(as);
      const info = property(id, name, scope);
      const { node, tag, field, attr, layer, spec, specs } = info;
      // It belongs to the layer in Studio, and means nothing to the app.
      if (name === "data-nox-name") throw refuse("locked_property");
      const set = field?.value;
      const isText = isContent(name) && !specs.has(name);
      const place: Range | undefined = isText
        ? soleText(node)
        : attr && { start: attr.getStart(ast), end: attr.end };
      if (isText && (!place || name !== "content" || set === undefined))
        throw refuse("invalid_path");
      if (place && set === undefined)
        throw new EditError(
          "needs_scope",
          `Only a text, a number, a choice or a switch can become a property, and ${name} has several parts. Add the property in the source.`,
        );
      // Without a value, the property hands on what a use gives it, and otherwise nothing changes.
      if (!place && spec.required)
        throw new EditError(
          "needs_scope",
          `This component needs ${name} and does not have it. Set it first.`,
        );
      const value = set ?? spec.default;
      const literal = value === undefined ? undefined : printLiteral(value);
      const owner = ownerAround(node);
      if (node.pos < owner.fn.body!.pos) throw refuse("locked_property");
      let type = word("string");
      if (!isText && !(layer.html && isPlainText(name))) {
        if (
          layer.local ||
          layer.external ||
          (!layer.html && dependsOnOthers(layer.name, name))
        )
          throw new EditError(
            "needs_scope",
            `Studio cannot tell the type of ${name}. Add the property in the source.`,
          );
        const of = layer.html
          ? style.quoted(layer.name)
          : `typeof ${tag.tagName.getText(ast)}`;
        const props = reactType(ast, "ComponentProps");
        type = {
          ...{ is: "index", key: style.quoted(name) },
          of: { is: "generic", name: props, of: [word(of)] },
        };
      }
      const prop: Prop = {
        ...{ name: as, type, tall: false },
        ...(literal !== undefined && { value: () => literal }),
      };
      const added = addProp(ast, owner, prop, style);
      const given = [
        added.value ?? as,
        ...(added.value && literal !== undefined ? [literal] : []),
      ].join(" ?? ");
      const text = isText ? `{${given}}` : `${name}={${given}}`;
      const own = place
        ? { ...place, text }
        : addText(source, tag, name, text, [...specs.keys()]);
      return {
        ...applyChanges(source, withProp(added, own)),
        touched: [node.getStart(ast), ...startsIn(added.deeper)],
      };
    },
    unwrap(id: string, scope?: LayerScope): Edited {
      const info = open(id, scope);
      const { layer, node, slot, held } = info;
      if (!info.container) throw notContainer();
      const content = isPair(node) ? visible(node) : [];
      const direct = isElement(node.parent);
      const whole = content.length === 1 && isElement(content[0]);
      // The value of a property can be a fragment, which has no place for the key of a list.
      const several =
        !!held && !held.list && content.length > 0 && !layer.fragment;
      // Where code expects one value, one element has to remain.
      if (!direct && !whole && !several)
        throw new EditError(
          "not_child",
          "Code expects a single element here. Change it in the source.",
        );
      allow(
        inside(node).map(({ layer }) => placed(layer)),
        (node) => problemAt(info, node),
      );
      const touched = [
        ...(direct ? [slot!.parent.getStart(ast)] : []),
        ...startsIn(layer).slice(1),
      ];
      if (held) touched.push(held.parent.getStart(ast));
      if (!direct && !whole && ts.isJsxElement(node)) {
        const { closingElement: closing } = node;
        return {
          ...applyChanges(source, [
            { start: layer.start, end: layer.openingEnd, text: "<>" },
            { start: closing.getStart(ast), end: closing.end, text: "</>" },
          ]),
          touched,
          fresh: { start: layer.start, end: layer.start + 1 },
        };
      }
      if (!content.length)
        return { ...applyChanges(source, [removal(source, layer)]), touched };
      const key = keyOf(node);
      const [only] = content;
      const heir =
        content.length === 1 && isElement(only) && !ts.isJsxFragment(only)
          ? ts.isJsxElement(only)
            ? only.openingElement
            : only
          : undefined;
      const keyed =
        key && heir && !keyOf(only as Element)
          ? [
              {
                start: heir.attributes.pos,
                end: heir.attributes.pos,
                text: key.text,
              },
            ]
          : [];
      // White space next to the tags goes away with them.
      const start = content[0].getStart(ast);
      const tail = content.at(-1)!;
      const blank = ts.isJsxText(tail) ? /\s*$/.exec(tail.text)![0].length : 0;
      const end = tail.end - blank;
      return {
        ...applyChanges(source, [
          { start: layer.start, end: start, text: "" },
          ...reindent(
            source,
            { start, end },
            indentOf(source, layer.start),
            verbatim,
          ),
          { start: end, end: layer.end, text: "" },
          ...keyed,
        ]),
        touched,
      };
    },
    retag(id: string, name: string, scope?: LayerScope): Edited {
      const info = open(id, scope);
      const { layer, node, tag, specs } = info;
      if (tag && layer.html) return retagHtml(info, name);
      if (!info.container) throw notContainer();
      // The catalog cannot tell what the properties of any other component mean.
      if (!tag || !known(layer) || !containers.includes(name as ComponentName))
        throw unavailable();
      const next = name as ComponentName;
      if (next === layer.name) return unchanged(source);
      const [children, closing] = ts.isJsxElement(node)
        ? [node.children, [node.closingElement]]
        : [[], []];
      const { props } = components[next];
      const attrs = tag.attributes.properties;
      allow([{ name: next }], (node) => problemAt(info, node));
      allow(
        inside(node).map(({ layer }) => placed(layer)),
        holding(next),
      );
      if (
        (!holdsText(next) &&
          children.some((n) => ts.isJsxText(n) && n.text.trim())) ||
        Object.entries(props).some(
          ([key, spec]) =>
            spec.required && !attrs.some((a) => a.name?.getText(ast) === key),
        )
      )
        throw unavailable();
      const { tags, changes } = named([next], node);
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
      for (const { tagName } of [tag, ...closing])
        changes.push({
          start: tagName.getStart(ast),
          end: tagName.end,
          text: tags[0],
        });
      return {
        ...applyChanges(source, changes),
        renamed: layer.start,
        touched: [layer.start],
      };
    },
    paste(
      id: string,
      text: string,
      index?: number,
      scope?: LayerScope,
      slot?: string,
    ): Edited {
      reach(id, scope, slot);
      const snippet = readSnippet(text);
      const { target, parent } = placeIn(
        id,
        { index, scope, slot },
        snippet.roots,
      );
      const { tags, changes } = named(snippet.names, parent ?? target.start);
      const map = new Map(snippet.names.map((name, i) => [name, tags[i]]));
      const newline = newlineOf(source);
      // A component returns one element.
      const several = !parent && snippet.roots.length > 1;
      const inner = several
        ? target.indent + style.deeper(target.indent, source)
        : target.indent;
      const print = snippet.print(map, inner, newline);
      const code = several
        ? `<>${newline}${inner}${print}${newline}${target.indent}</>`
        : slot !== undefined && snippet.roots.length > 1
          ? `<>${print}</>`
          : print;
      return put(parent, target, code, changes);
    },
    duplicate(id: string, scope?: LayerScope): Edited {
      const { slot } = child(id, scope);
      return {
        ...applyChanges(source, [copy(source, slot, renameIds(ids, slot))]),
        touched: [slot.parent.getStart(ast)],
      };
    },
    renumber(id: string): Edited {
      const { node } = find(id);
      const around: Range[] = [];
      for (let n: ts.Node = node; n; n = n.parent)
        if (isElement(n)) around.push({ start: n.getStart(ast), end: n.end });
      const changes = renumberIds(ids, around);
      return changes.length ? applyChanges(source, changes) : unchanged(source);
    },
    remove(id: string, scope?: LayerScope): Edited {
      const { layer, node, slot, held } = open(id, scope);
      if (held) {
        const { cut, parent } = movable(id, scope);
        return {
          ...applyChanges(source, [cut]),
          touched: [parent.getStart(ast)],
        };
      }
      const branch = slot ? undefined : branchOf(node);
      if (branch) return applyChanges(source, [{ ...branch, text: "null" }]);
      if (!slot) throw new EditError("not_child", because(layer));
      return {
        ...applyChanges(source, [removal(source, slot)]),
        touched: [slot.parent.getStart(ast)],
      };
    },
  };
  /** The changes for a new prop with the one that uses it, and the code that they move. */
  function withProp({ changes, deeper }: Added, ...own: Change[]): Change[] {
    const all = [...changes, ...own];
    if (!deeper) return all;
    const { start, end } = deeper;
    const line = start - beforeOnLine(source, start).length;
    const indent = indentOf(source, line);
    const moved = reindent(
      source,
      deeper,
      indent + style.deeper(indent, source),
      verbatim,
    );
    return [
      ...all,
      ...moved.filter(
        (c) =>
          c.start < end &&
          own.every((o) => c.end <= o.start || o.end <= c.start),
      ),
    ];
  }
  /** Tags that can stand in for each other have the same attributes, so all of them stay. */
  function exposeChildren(id: string, as: string, scope?: LayerScope): Edited {
    if (as !== "children")
      throw new EditError(
        "invalid_name",
        "What is inside of a component is called children.",
      );
    const { node, layer, tag } = open(id, scope);
    const content = isPair(node) ? visible(node) : [];
    if (
      !tag ||
      !content.length ||
      layer.local ||
      layer.external ||
      layer.drawing
    )
      throw notContainer();
    const owner = ownerAround(node);
    if (node.pos < owner.fn.body!.pos) throw notContainer();
    const type = word(reactType(ast, "ReactNode"));
    const only = layer.fields.find((f) => f.name === "content")?.value;
    const place = {
      start: tag.end,
      end: closingOf(node as Pair).getStart(ast),
    };
    if (typeof only === "string") {
      const value = printLiteral(only);
      const prop: Prop = {
        ...{ name: as, type, tall: false },
        value: () => value,
      };
      const added = addProp(ast, owner, prop, style);
      const given = added.value ? `${added.value} ?? ${value}` : as;
      return {
        ...applyChanges(
          source,
          withProp(added, { ...soleText(node)!, text: `{${given}}` }),
        ),
        touched: [node.getStart(ast), ...startsIn(added.deeper)],
      };
    }
    const inside = source.slice(place.start, place.end);
    const range = {
      start: place.start + /^[ \t\r\n]*/.exec(inside)![0].length,
      end: place.end - /[ \t\r\n]*$/.exec(inside)![0].length,
    };
    const locals = new Locals(ast, style.quoted);
    const [first] = content;
    const one =
      content.length === 1 &&
      isElement(first) &&
      first.getStart(ast) === range.start &&
      first.end === range.end;
    const braces = content.filter((n) => ts.isJsxExpression(n));
    const tall =
      source.slice(range.start, range.end).includes("\n") ||
      (!one && (content.some(isElement) || braces.length > 1));
    const flat = MARK + source.slice(range.start, range.end);
    const newline = newlineOf(source);
    const { fn, call } = owner;
    const [param] = fn.parameters;
    // A default in front of the body cannot use what is in there.
    if (
      call ||
      owner.type ||
      (param && ts.isIdentifier(param.name)) ||
      !locals.isFree(range)
    ) {
      const hook = locals.hookIn(range);
      if (hook)
        throw new EditError(
          "needs_scope",
          `${hook} has to run every time, also when a use has other content. Move it to the top of the component first.`,
        );
      const added = addProp(ast, owner, { name: as, type, tall: false }, style);
      const indent = indentOf(source, range.start);
      const outer = startsLine(source, range.start)
        ? indent
        : indent + style.deeper(indent, source);
      const unit = style.deeper(indent, source);
      const inner = outer + unit;
      const deep = one ? inner : inner + unit;
      const open = `{${added.value ?? as} ?? `;
      const [before, after] = one
        ? [`(${newline}${inner}`, `${newline}${outer})}`]
        : tall
          ? [
              `(${newline}${inner}<>${newline}${deep}`,
              `${newline}${inner}</>${newline}${outer})}`,
            ]
          : ["<>", "</>}"];
      const edited = applyChanges(
        source,
        withProp(
          added,
          { start: range.start, end: range.start, text: open + before },
          ...(tall || one ? reindent(source, range, deep, verbatim) : []),
          { start: range.end, end: range.end, text: after },
        ),
      );
      const start = edited.locate(range.start)!;
      return {
        ...edited,
        touched: [
          node.getStart(ast),
          ...startsIn(range),
          ...startsIn(added.deeper),
        ],
        ...(!one && {
          added: [start - before.length + before.indexOf("<>")],
        }),
      };
    }
    let deep = "";
    const prop: Prop = {
      ...{ name: as, type, tall },
      value(indent) {
        const unit = style.deeper(indent, source);
        const inner = indent + unit;
        deep = one ? inner : inner + unit;
        if (!tall) return one ? flat : `<>${flat}</>`;
        const text = one
          ? MARK
          : `<>${newline}${deep}${MARK}${newline}${inner}</>`;
        return `(${newline}${inner}${text}${newline}${indent})`;
      },
    };
    const { changes: added } = addProp(ast, owner, prop, style);
    const inner = applyChanges(source, reindent(source, range, deep, verbatim));
    const text = inner.source.slice(
      range.start,
      range.end + inner.source.length - source.length,
    );
    const holder = added.find((c) => c.text.includes(MARK))!;
    const offset = holder.text.indexOf(MARK);
    const changes = added.map((c) =>
      c === holder
        ? { ...c, text: c.text.replace(MARK, () => (tall ? text : "")) }
        : c,
    );
    const before = changes.filter(
      (c) => c.end <= holder.start && c.start < holder.start,
    );
    const start = shift(before, holder.start) + offset;
    const edited = applyChanges(source, [
      ...changes,
      { ...place, text: `{${as}}` },
    ]);
    const lead = /<>[ \t\r\n]*$/.exec(holder.text.slice(0, offset))?.[0].length;
    return {
      ...edited,
      locate(at) {
        if (at < range.start || range.end <= at) return edited.locate(at);
        const to = inner.locate(at);
        return to === undefined ? undefined : start + to - range.start;
      },
      touched: [node.getStart(ast), ...startsIn(range)],
      ...(!one && lead && { added: [start - lead] }),
    };
  }
  function retagHtml(info: Info, name: string): Edited {
    const { layer, node, tag } = info;
    if (name === layer.name) return unchanged(source);
    if (!swapsOf(layer.name).includes(name)) throw unavailable();
    allow([{ name }], (node) => problemAt(info, node));
    allow(
      inside(node).map(({ layer }) => placed(layer)),
      holding(name),
    );
    const names = [
      tag!,
      ...(ts.isJsxElement(node) ? [node.closingElement] : []),
    ];
    return {
      ...applyChanges(
        source,
        names.map(({ tagName }) => ({
          start: tagName.getStart(ast),
          end: tagName.end,
          text: name,
        })),
      ),
      renamed: layer.start,
      touched: [layer.start],
    };
  }
  function removeAttribute(
    node: Element,
    tag: ts.JsxOpeningLikeElement,
    attr: ts.JsxAttribute,
  ): Edited {
    return apply(node, attributeRemoval(tag, attr));
  }
  function attributeRemoval(
    tag: ts.JsxOpeningLikeElement,
    attr: ts.JsxAttributeLike,
  ): Change {
    const attrs = tag.attributes.properties;
    const at = attrs.indexOf(attr);
    const range = { start: attr.getStart(ast), end: attr.end };
    const previous = at ? attrs[at - 1].end : tag.attributes.pos;
    // A comment in front of the property stays where it is.
    const commented = source.slice(previous, range.start).trim();
    return commented
      ? removal(source, range)
      : { start: previous, end: range.end, text: "" };
  }
  return {
    source,
    /** What the engines send. */
    wire,
    /** The same with everything the catalog and the source say about it. */
    model: expand(wire, source, { lockParts: false, project }),
    preview,
    broken,
    tidy,
    /** What the settings of the project change in what was just written. */
    restyle: (written: readonly Range[]) => style.restyle(ast, written),
    /** What HTML does not allow in the file as it is, with how often. */
    nesting: () => nestingOf(wire.layers, project),
    /** The imported components that nothing uses. */
    unused: () => own().flatMap((i) => (i.used ? [] : [i.name])),
    used: () => own().flatMap((i) => (i.used ? [i.name] : [])),
    /** The imports that nothing uses, whatever they are. */
    idle() {
      const used = usedNames(ast);
      return importedNames(ast).filter((name) => !used.has(name));
    },
    /** The source without the import of a name. */
    withoutAny(name: string) {
      const change = removeName(ast, name, style);
      return change ? applyChanges(source, [change]).source : source;
    },
    /** The code of a function at the top of the file. */
    functionNamed(name: string) {
      const found = ast.statements.find(
        (s) => ts.isFunctionDeclaration(s) && s.name?.text === name,
      )!;
      return source.slice(found.getStart(ast), found.end);
    },
    /** What the component of an extraction needs of the imports. */
    carried(id: string, to = id, module = "./new") {
      const { node } = find(id);
      const range = stretchOf(node, find(to).node);
      const key = to === id ? keyOf(node) : undefined;
      const { imports, types } = new Locals(ast, style.quoted).needs(
        range,
        key,
        true,
      );
      const newline = newlineOf(source);
      const idle = this.idle();
      // The classic transform of JSX needs a name that nothing else seems to use.
      const needs = (name: string) =>
        imports.has(name) || (name === "React" && idle.includes(name));
      const directives: string[] = [];
      for (const s of ast.statements) {
        if (!ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression))
          break;
        directives.push(s.getText(ast) + newline + newline);
      }
      const home = pathFrom(file, `${module}.tsx`);
      const isNear = module.startsWith("./") && !module.includes("/", 2);
      const called = (module: string) =>
        isNear || !/^\.\.?(\/|$)/.test(module)
          ? module
          : relativeTo(home, pathFrom(file, module));
      const lines = ast.statements.flatMap((s) => {
        const line =
          ts.isImportDeclaration(s) &&
          carryImport(ast, s, needs, style, called);
        return line ? [line + newline] : [];
      });
      if (types.size)
        lines.push(
          importTypes(ast, neighbor(file, home), [...types], style) + newline,
        );
      return `${directives.join("")}${lines.join("")}${lines.length ? newline : ""}`;
    },
    /** The source without the import of a component, which nothing may use. */
    without(name: string) {
      const found = own().find((i) => i.name === name && !i.used);
      if (!found) return source;
      return applyChanges(source, [
        removeImport(source, found.specifier, style),
      ]).source;
    },
    operations,
    edit: (id: string, key: string, value: AnyValue, options?: Options) =>
      operations.set(id, key, value, options).source,
    insert: (id: string, name: string, index?: number) =>
      operations.insert(id, name, index).source,
    move: (id: string, to: string) => operations.move(id, to).source,
  };
}
