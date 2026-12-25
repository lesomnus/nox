import ts from "typescript";
import { presets, type ComponentName } from "../../../../tooling/catalog";
import { EditError } from "./error";
import { isNameTaken } from "./scope";

export type Element = ts.JsxElement | ts.JsxSelfClosingElement;
export type Change = { start: number; end: number; text: string };
// `locate` maps the start of an element that survives the edit to its new position.
export type Edited = { source: string; locate: (at: number) => number };

export const unchanged = (source: string): Edited => ({
  source,
  locate: (at) => at,
});

// Changes are ordered by position and never overlap.
export function applyChanges(source: string, changes: Change[]): Edited {
  let result = source;
  for (const { start, end, text } of [...changes].reverse())
    result = result.slice(0, start) + text + result.slice(end);
  return {
    source: result,
    locate: (at) =>
      changes.reduce(
        (to, c) => (c.end <= at ? to + c.text.length - (c.end - c.start) : to),
        at,
      ),
  };
}

// Names under which this file can refer to Nox components.
export type NoxImports = {
  names: Map<string, ComponentName>;
  namespaces: Set<string>;
  // The first value import whose braces can take another name.
  extendable?: ts.NamedImports;
};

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

export function move(source: string, node: Element, to: Element): Edited {
  const group = reorderableChildren(node.parent);
  if (!group.includes(to))
    throw new EditError(
      "not_siblings",
      "Only direct siblings can be reordered.",
    );
  const ordered = [...group];
  ordered.splice(group.indexOf(node), 1);
  ordered.splice(group.indexOf(to), 0, node);
  // Whitespace between the siblings stays where it is.
  const moved: { from: ts.Node; start: number }[] = [];
  const first = group[0].getStart();
  let result = source.slice(0, first);
  let end = first;
  group.forEach((slot, i) => {
    result += source.slice(end, slot.getStart());
    moved.push({ from: ordered[i], start: result.length });
    result += ordered[i].getText();
    end = slot.end;
  });
  return {
    source: result + source.slice(end),
    locate(at) {
      const owner = moved.find(
        ({ from }) => from.getStart() <= at && at < from.end,
      );
      return owner ? owner.start + at - owner.from.getStart() : at;
    },
  };
}

function extendImport(
  source: string,
  imports: ts.NamedImports,
  name: string,
): Change {
  const { elements } = imports;
  const last = elements.at(-1);
  if (!last) {
    const start = imports.getStart() + 1;
    const blank = !source.slice(start, imports.end - 1).trim();
    return { start, end: blank ? imports.end - 1 : start, text: ` ${name} ` };
  }
  // Repeat the spacing in front of the last name so that one name per line stays that way.
  const space = /\s*$/.exec(source.slice(0, last.getStart()))![0];
  const line = /\r?\n[^\n]*$/.exec(space)?.[0];
  const separator = line ?? (elements.length > 1 ? space : " ");
  return { start: last.end, end: last.end, text: "," + separator + name };
}

// Snippets are selected by name, never supplied as code by the client.
export function insert(
  source: string,
  parent: ts.JsxElement,
  name: ComponentName,
  imports: NoxImports,
  isShadowed: (name: string) => boolean,
): Edited {
  const existing =
    [...imports.names.keys()].find(
      (local) => imports.names.get(local) === name && !isShadowed(local),
    ) ??
    [...imports.namespaces]
      .filter((local) => !isShadowed(local))
      .map((local) => `${local}.${name}`)[0];
  const snippet = presets[name as keyof typeof presets](existing ?? name);
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const start = parent.closingElement.getStart();
  const indent = source.slice(source.lastIndexOf("\n", start - 1) + 1, start);
  const text = indent.trim()
    ? snippet
    : (indent.includes("\t") ? "\t" : "  ") + snippet + newline + indent;
  const addition = { start, end: start, text };
  if (existing) return applyChanges(source, [addition]);
  if (isNameTaken(parent.getSourceFile(), name))
    throw new EditError(
      "name_conflict",
      `${name} already means something else in this file. Import it from Nox under an alias first.`,
    );
  if (!imports.extendable)
    throw new EditError("missing_import", "Missing Nox import.");
  return applyChanges(source, [
    extendImport(source, imports.extendable, name),
    addition,
  ]);
}
