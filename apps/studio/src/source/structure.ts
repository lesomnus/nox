import ts from "typescript";
import type { ComponentName } from "../../../../tooling/catalog";
import { EditError } from "./error";
import { isElement, type Change, type Edited, type Element } from "./layout";
import { isNameTaken } from "./scope";

// Names under which this file can refer to Nox components.
export type NoxImports = {
  names: Map<string, ComponentName>;
  namespaces: Set<string>;
  // The first value import with names in braces, which can take another one.
  extendable?: ts.NamedImports;
};

// Never move a child through an expression or a comment whose ownership is unclear.
export function reorderableChildren(parent: ts.Node) {
  if (!ts.isJsxElement(parent) && !ts.isJsxFragment(parent)) return [];
  const children = parent.children.filter(
    (n) => !ts.isJsxText(n) || n.text.trim(),
  );
  return children.every(isElement) ? children : [];
}

export function move(source: string, node: Element, to: Element): Edited {
  const group = reorderableChildren(node.parent);
  if (!group.includes(to))
    throw new EditError(
      "not_siblings",
      "Only direct siblings in a container can be reordered.",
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
  const last = elements.at(-1)!;
  // Repeat the spacing in front of the last name so that one name per line stays that way.
  const space = /\s*$/.exec(source.slice(0, last.getStart()))![0];
  const line = /\r?\n[^\n]*$/.exec(space)?.[0];
  const separator = line ?? (elements.length > 1 ? space : " ");
  return { start: last.end, end: last.end, text: "," + separator + name };
}

/** The name a component has in this file, importing it when it has none. */
export function reference(
  file: ts.SourceFile,
  name: ComponentName,
  imports: NoxImports,
  isShadowed: (name: string) => boolean,
): { tag: string; changes: Change[] } {
  const existing =
    [...imports.names.keys()].find(
      (local) => imports.names.get(local) === name && !isShadowed(local),
    ) ??
    [...imports.namespaces]
      .filter((local) => !isShadowed(local))
      .map((local) => `${local}.${name}`)[0];
  if (existing) return { tag: existing, changes: [] };
  if (isNameTaken(file, name))
    throw new EditError(
      "name_conflict",
      `${name} already means something else in this file. Import it from Nox under an alias first.`,
    );
  if (!imports.extendable)
    throw new EditError("missing_import", "Missing Nox import.");
  return {
    tag: name,
    changes: [extendImport(file.text, imports.extendable, name)],
  };
}
