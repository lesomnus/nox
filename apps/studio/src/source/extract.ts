import ts from "typescript";
import { EditError } from "./error";
import { hasSemicolons } from "./imports";
import { newlineOf } from "./layout";
import { isNameTaken } from "./scope";
import type { Style } from "./style";

export type Prop = [name: string, type: string | [string, string][]];

/** Refuses a name that no new component can have. */
export function checkName(ast: ts.SourceFile, name: string, module?: string) {
  if (!/^[A-Z][A-Za-z0-9]*$/.test(name))
    throw new EditError(
      "invalid_name",
      "Start with a capital letter, and use only letters and digits.",
    );
  if (module !== undefined && !/^\.\/[\w$.-]+$/.test(module))
    throw new EditError("invalid_name", "Choose a file next to this one.");
  if (isNameTaken(ast, name))
    throw new EditError(
      "name_taken",
      `${name} already means something else in this file.`,
    );
}

/** The code of a function up to its body, the way Prettier writes it. */
function signature(
  ast: ts.SourceFile,
  name: string,
  props: readonly Prop[],
  exported: boolean,
  style: Style,
) {
  const newline = newlineOf(ast.text);
  const unit = style.deeper("", ast.text);
  const { pad, comma } = style;
  const end = hasSemicolons(ast, style) ? ";" : "";
  const head = `${exported ? "export " : ""}function ${name}(`;
  if (!props.length) return `${head}) {`;
  const flat = ([name, type]: Prop): string =>
    `${name}: ${typeof type === "string" ? type : `{${pad}${type.map(flat).join("; ")}${pad}}`}`;
  const names = props.map(([name]) => name);
  const short = `${head}{${pad}${names.join(", ")}${pad}}: {${pad}${props.map(flat).join("; ")}${pad}}) {`;
  if (style.columns(short) <= style.width) return short;
  const line = (prop: Prop) => {
    const [name, type] = prop;
    const text = `${unit}${flat(prop)}${end}`;
    if (typeof type === "string" || style.columns(text) <= style.width)
      return text + newline;
    const members = type.map((m) => `${unit}${unit}${flat(m)}${end}${newline}`);
    return `${unit}${name}: {${newline}${members.join("")}${unit}}${end}${newline}`;
  };
  return `${head}{${newline}${names.map((name) => `${unit}${name}`).join(`,${newline}`)}${comma}${newline}}: {${newline}${props.map(line).join("")}}) {`;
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
  const head = signature(ast, name, props, exported, style) + newline + unit;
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
