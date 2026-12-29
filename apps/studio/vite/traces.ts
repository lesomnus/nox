import { parseAst } from "vite";

/** Any node of a syntax tree. */
export type Node = { type: string; [key: string]: any };
const isNode = (value: unknown): value is Node =>
  typeof (value as Node | null)?.type === "string";
export function partsOf(node: Node): Node[] {
  const parts: Node[] = [];
  for (const key in node) {
    const value: unknown = node[key];
    if (Array.isArray(value)) parts.push(...value.filter(isNode));
    else if (isNode(value)) parts.push(value);
  }
  return parts;
}
/** A node and everything in it. */
function inside(node: Node): Node[] {
  const all = [node];
  // It grows on the way. A screen has tens of thousands, one deep in the other.
  for (const next of all) all.push(...partsOf(next));
  return all;
}

/** The names that a pattern declares. */
const namesIn = (pattern: Node | null): string[] => {
  switch (pattern?.type) {
    case "Identifier":
      return [pattern.name];
    case "ObjectPattern":
      return pattern.properties.flatMap((p: Node) =>
        namesIn(p.type === "RestElement" ? p : p.value),
      );
    case "ArrayPattern":
      return pattern.elements.flatMap(namesIn);
    case "AssignmentPattern":
      return namesIn(pattern.left);
    case "RestElement":
      return namesIn(pattern.argument);
    default:
      return [];
  }
};
/** What `a.b.c` belongs to. */
const rootOf = (node: Node): Node =>
  node.type === "MemberExpression" ? rootOf(node.object) : node;

/** Calls of these return something new and do nothing else. */
const FACTORIES = new Set([
  "createContext",
  "createElement",
  "forwardRef",
  "lazy",
  "memo",
]);
const JSX = /^react\/jsx-(dev-)?runtime$/;
const SETUP = "@lesomnus/nox-studio";
const PLAIN_CALLS =
  /^(encodeURI(Component)?|parseFloat|parseInt|structuredClone|Array|Boolean|JSON|Math|Number|Object|String|Symbol|Intl)$/;
const CHANGES_OBJECT =
  /^(assign|definePropert(y|ies)|setPrototypeOf|preventExtensions)$/;
const PLAIN_CLASSES = /^(Error|Intl|RegExp|URL|URLSearchParams)$/;
/** Methods of lists and texts that leave them as they are. */
const READS =
  /^(at|concat|entries|every|filter|find|findIndex|flat|flatMap|includes|indexOf|join|keys|map|padEnd|padStart|reduce|repeat|replace|replaceAll|slice|some|split|toFixed|toLocaleString|toLowerCase|toReversed|toSorted|toString|toUpperCase|trim|values)$/;
/** Methods that change what they are called on. */
const WRITES =
  /^(add|append|clear|copyWithin|delete|fill|pop|push|reverse|set|shift|sort|splice|unshift)$/;

/**
 * Whether a module can leave something behind that a page which loads anew does not have: it does
 * more than declare things when it runs, or it keeps something that changes later. A screen after
 * it could then look different. What this cannot tell counts as a trace, so a mistake costs time
 * and nothing else.
 */
export function leavesTraces(code: string): boolean {
  let body: Node[];
  try {
    ({ body } = parseAst(code) as unknown as { body: Node[] });
  } catch {
    return true;
  }
  /** Names of this module, and what an import stands for. */
  const own = new Set<string>();
  const imported = new Map<string, { from: string; name?: string }>();
  const statements = body.map((node) =>
    /^Export(Named|Default)/.test(node.type) && node.declaration
      ? (node.declaration as Node)
      : node,
  );
  for (const node of statements) {
    if (node.type === "ImportDeclaration")
      for (const { local, imported: what } of node.specifiers) {
        imported.set(local.name, {
          from: String(node.source.value),
          name: what && (what.name ?? what.value),
        });
        own.add(local.name);
      }
    else if (node.type === "VariableDeclaration")
      for (const { id } of node.declarations)
        for (const name of namesIn(id)) own.add(name);
    else if (node.id) own.add(node.id.name);
  }

  const isPlainFunction = (node: Node) =>
    node.type === "ArrowFunctionExpression" &&
    node.body.type !== "BlockStatement"
      ? isPlain(node.body)
      : node.type === "Identifier" &&
        /^(Boolean|Number|String)$/.test(node.name);
  const isPlainCall = ({ callee, arguments: given }: Node): boolean => {
    const plain = given.every(isPlain);
    // How compilers write an `enum`.
    if (/^(Arrow)?FunctionExpression$/.test(callee.type))
      return (
        given.length === 1 &&
        given[0].type === "LogicalExpression" &&
        given[0].right.type === "ObjectExpression"
      );
    const root = rootOf(callee);
    if (root.type === "Identifier") {
      const source = imported.get(root.name);
      const name =
        callee.type === "MemberExpression"
          ? callee.property.name
          : source?.name;
      if (source && JSX.test(source.from)) return plain;
      if (source?.from === "react") return plain && FACTORIES.has(name);
      if (source?.from === SETUP) return plain && name === "defineSetup";
      if (!own.has(root.name) && PLAIN_CALLS.test(root.name))
        return (
          plain &&
          (!CHANGES_OBJECT.test(name) ||
            // Such as the parts of a component.
            (name === "assign" && isDeclaredHere(given[0])))
        );
    }
    return (
      callee.type === "MemberExpression" &&
      !callee.computed &&
      READS.test(callee.property.name) &&
      isPlain(callee.object) &&
      given.every((a: Node) =>
        /Function/.test(a.type) ? isPlainFunction(a) : isPlain(a),
      )
    );
  };
  const isDeclaredHere = (node: Node) => {
    const { type, name } = rootOf(node);
    return (
      type === "ObjectExpression" ||
      type === "FunctionExpression" ||
      (type === "Identifier" && own.has(name) && !imported.has(name))
    );
  };
  const isPlainClass = ({ superClass, body }: Node) =>
    (!superClass || isPlain(superClass)) &&
    body.body.every(
      (member: Node) =>
        (!member.computed || isPlain(member.key)) &&
        (member.type === "StaticBlock"
          ? member.body.every(
              ({ type, expression }: Node) =>
                type === "ExpressionStatement" &&
                expression.type === "AssignmentExpression" &&
                rootOf(expression.left).type === "ThisExpression" &&
                isPlain(expression.right),
            )
          : !member.static ||
            member.type !== "PropertyDefinition" ||
            !member.value ||
            isPlain(member.value)),
    );
  /** Whether nothing happens when an expression is evaluated. */
  const isPlain = (node: Node): boolean => {
    switch (node.type) {
      case "Literal":
      case "Identifier":
      case "ThisExpression":
      case "MetaProperty":
      case "FunctionExpression":
      case "ArrowFunctionExpression":
        return true;
      case "ClassExpression":
        return isPlainClass(node);
      case "CallExpression":
        return isPlainCall(node);
      case "NewExpression": {
        const { type, name } = rootOf(node.callee);
        return (
          type === "Identifier" &&
          !own.has(name) &&
          PLAIN_CLASSES.test(name) &&
          node.arguments.every(isPlain)
        );
      }
      case "UnaryExpression":
        return node.operator !== "delete" && isPlain(node.argument);
      case "ArrayExpression":
      case "BinaryExpression":
      case "ChainExpression":
      case "ConditionalExpression":
      case "LogicalExpression":
      case "MemberExpression":
      case "ObjectExpression":
      case "ParenthesizedExpression":
      case "PrivateIdentifier":
      case "Property":
      case "SequenceExpression":
      case "SpreadElement":
      case "TemplateElement":
      case "TemplateLiteral":
        return partsOf(node).every(isPlain);
      default:
        return false;
    }
  };

  const isDeclaration = (node: Node): boolean => {
    switch (node.type) {
      case "ImportDeclaration":
      case "ExportAllDeclaration":
      case "ExportNamedDeclaration":
      case "FunctionDeclaration":
      case "EmptyStatement":
        return true;
      case "ClassDeclaration":
        return isPlainClass(node);
      case "VariableDeclaration":
        return node.declarations.every(
          ({ init }: Node) => !init || isPlain(init),
        );
      case "ExpressionStatement": {
        const { type, left, right } = node.expression as Node;
        // Such as `Card.displayName = "Card"`.
        return type === "AssignmentExpression"
          ? left.type === "MemberExpression" &&
              isDeclaredHere(left) &&
              isPlain(right)
          : isPlain(node.expression);
      }
      default:
        // `export default` of an expression.
        return isPlain(node);
    }
  };
  if (!statements.every(isDeclaration)) return true;

  const all = new Map(statements.map((s) => [s, inside(s)]));
  /** Every name that is declared anywhere, so that the others are those of the browser. */
  const known = new Set(own);
  for (const node of [...all.values()].flat()) {
    if (node.type === "VariableDeclarator")
      for (const name of namesIn(node.id)) known.add(name);
    if (/Function/.test(node.type)) {
      for (const name of node.params.flatMap(namesIn)) known.add(name);
      if (node.id) known.add(node.id.name);
    }
    if (node.type === "CatchClause")
      for (const name of namesIn(node.param)) known.add(name);
    if (/^Class/.test(node.type) && node.id) known.add(node.id.name);
  }
  /** Something that stays when the component that changes it is gone. */
  const stays = (target: Node) => {
    const { type, name } = rootOf(target);
    return type === "Identifier" && (own.has(name) || !known.has(name));
  };
  const changesLater = (node: Node): boolean => {
    switch (node.type) {
      case "AssignmentExpression":
        return /Pattern$/.test(node.left.type)
          ? namesIn(node.left).some((name) => own.has(name) || !known.has(name))
          : stays(node.left);
      case "UpdateExpression":
        return stays(node.argument);
      case "UnaryExpression":
        return node.operator === "delete" && stays(node.argument);
      case "CallExpression": {
        const { callee } = node;
        if (callee.type !== "MemberExpression" || callee.computed) return false;
        const { type, name } = rootOf(callee);
        const method = callee.property.name;
        if (type !== "Identifier") return false;
        if (own.has(name)) return WRITES.test(method);
        return (
          !known.has(name) &&
          (name === "customElements" ||
            (name === "CSS" && method === "registerProperty") ||
            (name === "document" && WRITES.test(method)))
        );
      }
      default:
        return false;
    }
  };
  return statements.some((statement) => {
    const parts = all.get(statement)!;
    // `Card.displayName = …` beside the functions was looked at above.
    const top =
      statement.type === "ExpressionStatement" ? statement.expression : null;
    return parts.some((node) => node !== top && changesLater(node));
  });
}
