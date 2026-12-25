import ts from "typescript";
import type { SourceProblem } from "../../../../tooling/catalog";
import type { Change, Range } from "./layout";
import { isCondition } from "./placement";

const defines = ["id", "titleId"];
const refers = [
  "htmlFor",
  "aria-labelledby",
  "aria-describedby",
  "aria-controls",
  "aria-owns",
  "aria-activedescendant",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
];
/** A DOM ID, or a list of them, that is written as a string. */
type Use = Range & {
  text: string;
  defines: boolean;
  /** Not every render has it. */
  conditional: boolean;
};

/** Every static ID in the source, in order. */
export function idsIn(ast: ts.SourceFile) {
  const uses: Use[] = [];
  function visit(node: ts.Node, conditional: boolean) {
    if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name)) {
      const name = node.name.text;
      const init = node.initializer;
      const value = init && ts.isJsxExpression(init) ? init.expression : init;
      if (
        value &&
        ts.isStringLiteral(value) &&
        (defines.includes(name) || refers.includes(name))
      ) {
        const start = value.getStart(ast) + 1;
        uses.push({
          start,
          end: value.end - 1,
          text: ast.text.slice(start, value.end - 1),
          defines: defines.includes(name),
          conditional,
        });
      }
    }
    const inside = conditional || isCondition(node);
    ts.forEachChild(node, (child) => visit(child, inside));
  }
  visit(ast, false);
  return uses;
}

/** Gives the IDs that a copy of the range defines new names, wherever the copy uses them. */
export function renameIds(
  uses: readonly Use[],
  { start, end }: Range,
): Change[] {
  const taken = new Set(uses.filter((u) => u.defines).map((u) => u.text));
  const inside = uses.filter((u) => start <= u.start && u.end <= end);
  const names = new Map<string, string>();
  for (const { defines, text } of inside) {
    if (!defines || !text || names.has(text)) continue;
    const base = text.replace(/-\d+$/, "") || text;
    let number = 2;
    while (taken.has(`${base}-${number}`)) number++;
    names.set(text, `${base}-${number}`);
    taken.add(`${base}-${number}`);
  }
  return inside.flatMap((use) => {
    const text = use.text
      .split(" ")
      .map((id) => names.get(id) ?? id)
      .join(" ");
    return text === use.text ? [] : [{ start: use.start, end: use.end, text }];
  });
}

/** IDs that more than one element has at the same time. */
export function duplicateIds(
  uses: readonly Use[],
  lineOf: (at: number) => number,
  layerAt: (at: number) => string | undefined,
): SourceProblem[] {
  const seen = new Map<string, number>();
  return uses.flatMap((use): SourceProblem[] => {
    if (!use.defines || use.conditional || !use.text) return [];
    const first = seen.get(use.text);
    if (first === undefined) {
      seen.set(use.text, lineOf(use.start));
      return [];
    }
    const layer = layerAt(use.start);
    return [
      {
        code: "duplicate_id",
        message: `The id "${use.text}" is already used on line ${first}.`,
        line: lineOf(use.start),
        ...(layer && { layer }),
      },
    ];
  });
}
