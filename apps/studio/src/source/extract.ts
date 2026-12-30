import ts from "typescript";
import { EditError } from "./error";
import { hasSemicolons } from "./imports";
import { afterOnLine, beforeOnLine, newlineOf, type Change } from "./layout";
import { isNameTaken } from "./scope";
import type { Style } from "./style";
import { signature, type Prop } from "./types";

/** Refuses a name that no new component can have. */
export function checkName(
  ast: ts.SourceFile,
  name: string,
  file: string,
  module?: string,
) {
  if (!/^[A-Z][A-Za-z0-9]*$/.test(name))
    throw new EditError(
      "invalid_name",
      "Start with a capital letter, and use only letters and digits.",
    );
  if (
    module !== undefined &&
    (!/^(\.\/|(\.\.\/)+)((?!\.\.?\/)[\w$.-]+\/)*[\w$.-]+$/.test(module) ||
      module.split("../").length > file.split("/").length)
  )
    throw new EditError(
      "invalid_name",
      "Choose a file by its path from this one, such as ./card.",
    );
  if (isNameTaken(ast, name))
    throw new EditError(
      "name_taken",
      `${name} already means something else in this file.`,
    );
}

/** A component that returns `body`, in the parts around that. */
export function componentAround(
  ast: ts.SourceFile,
  name: string,
  props: readonly Prop[],
  {
    several,
    lines,
    exported,
  }: { several: boolean; lines: boolean; exported: boolean },
  style: Style,
) {
  const newline = newlineOf(ast.text);
  const unit = style.deeper("", ast.text);
  const end = hasSemicolons(ast, style) ? ";" : "";
  const start = `${exported ? "export " : ""}function ${name}`;
  const own = signature(start, props, { end, unit, newline }, style);
  const head = `${own} {${newline}${unit}`;
  const inner = unit + unit;
  if (several)
    return {
      before: `${head}return (${newline}${inner}<>${newline}${inner}${unit}`,
      after: `${newline}${inner}</>${newline}${unit})${end}${newline}}`,
      indent: inner + unit,
    };
  if (lines)
    return {
      before: `${head}return (${newline}${inner}`,
      after: `${newline}${unit})${end}${newline}}`,
      indent: inner,
    };
  return {
    before: `${head}return `,
    after: `${end}${newline}}`,
    indent: unit,
  };
}

/** Lets other files import types of this one that they cannot reach yet. */
export function exportTypes(
  ast: ts.SourceFile,
  types: ReadonlySet<string>,
  style: Style,
): Change[] {
  const source = ast.text;
  const newline = newlineOf(source);
  const exported = new Set(
    ast.statements.flatMap((s) =>
      ts.isExportDeclaration(s) &&
      !s.moduleSpecifier &&
      s.exportClause &&
      ts.isNamedExports(s.exportClause)
        ? s.exportClause.elements.flatMap((e) =>
            e.name.text === (e.propertyName ?? e.name).text ? e.name.text : [],
          )
        : [],
    ),
  );
  const done = new Set<string>();
  return ast.statements.flatMap((s): Change[] => {
    if (!ts.isTypeAliasDeclaration(s) && !ts.isInterfaceDeclaration(s))
      return [];
    const name = s.name.text;
    const has = (kind: ts.SyntaxKind) =>
      !!s.modifiers?.some((m) => m.kind === kind);
    if (!types.has(name) || exported.has(name)) return [];
    const isDefault = has(ts.SyntaxKind.DefaultKeyword);
    if (has(ts.SyntaxKind.ExportKeyword) && !isDefault) return [];
    const start = s.getStart(ast);
    const columns = style.columns(
      beforeOnLine(source, start) +
        afterOnLine(source, start).replace(/\r$/, ""),
    );
    const isFull =
      columns <= style.width && columns + "export ".length > style.width;
    if (!isDefault && !isFull) return [{ start, end: start, text: "export " }];
    // Another line has room for it. Several parts of an interface need only one.
    if (done.has(name)) return [];
    done.add(name);
    const rest = afterOnLine(source, s.end).replace(/\r$/, "");
    const free = /^[ \t]*(\/\/.*)?$/.test(rest);
    const at = s.end + (free ? rest.length : 0);
    const end = hasSemicolons(ast, style) ? ";" : "";
    const { pad } = style;
    const text = `${newline}export type {${pad}${name}${pad}}${end}${free ? "" : newline}`;
    return [{ start: at, end: at, text }];
  });
}
