import ts from "typescript";
import { presets, type ComponentName } from "../../../../tooling/catalog";

export type Element = ts.JsxElement | ts.JsxSelfClosingElement;

// Never move a child through an expression or a comment whose ownership is unclear.
export function reorderableChildren(parent: ts.Node) {
  if (!ts.isJsxElement(parent)) return [];
  const children = parent.children.filter(
    (n) => !ts.isJsxText(n) || n.text.trim(),
  );
  return children.every(
    (n) => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n),
  )
    ? children
    : [];
}

export function move(source: string, node: Element, to: Element) {
  const group = reorderableChildren(node.parent);
  if (!group.includes(to))
    throw new Error("Only direct siblings can be reordered.");
  const ordered = [...group];
  ordered.splice(group.indexOf(node), 1);
  ordered.splice(group.indexOf(to), 0, node);
  let result = source;
  for (let i = group.length - 1; i >= 0; i--) {
    const child = group[i];
    if (ordered[i] !== child)
      result =
        result.slice(0, child.getStart()) +
        ordered[i].getText() +
        result.slice(child.end);
  }
  return result;
}

// Snippets are selected by name, never supplied as code by the client.
export function insert(
  source: string,
  parent: Element,
  name: string,
  names: Map<string, ComponentName>,
) {
  if (!ts.isJsxElement(parent) || !Object.hasOwn(presets, name))
    throw new Error("Invalid insertion");
  const existing = [...names.keys()].find((local) => names.get(local) === name);
  const local = existing ?? name;
  const snippet = presets[name as keyof typeof presets](local);
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const start = parent.closingElement.getStart();
  const indent = source.slice(source.lastIndexOf("\n", start - 1) + 1, start);
  const addition = indent.trim() ? snippet : "  " + snippet + newline + indent;
  const updated = source.slice(0, start) + addition + source.slice(start);
  if (existing) return updated;
  // Be conservative about introducing a local name that the file already uses.
  if (new RegExp("\\b" + name + "\\b").test(source))
    throw new Error("Import " + name + " from Nox first or use an alias.");
  const decl = parent
    .getSourceFile()
    .statements.find(
      (s) =>
        ts.isImportDeclaration(s) &&
        ts.isStringLiteral(s.moduleSpecifier) &&
        s.moduleSpecifier.text === "@lesomnus/nox",
    );
  if (!decl) throw new Error("Missing Nox import.");
  const index = decl.getStart();
  return (
    updated.slice(0, index) +
    `import { ${name} } from "@lesomnus/nox";` +
    newline +
    updated.slice(index)
  );
}
