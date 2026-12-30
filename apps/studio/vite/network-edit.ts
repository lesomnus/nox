import type * as TS from "typescript";
import type { FrameNetwork, NetworkMode } from "../src/client/network";
import type { Format } from "../src/source/style";

/** What the configuration should say. Without `hosts`, those that it has stay as they are. */
export type NetworkEdit = { mode: NetworkMode; hosts?: readonly string[] };
/** The same for the module that surrounds the screens. */
export type SetupEdit = { setup: string };
export type ConfigEdit = NetworkEdit | SetupEdit;
/** The whole text with the edit, or why only a person can make it. */
export type EditedConfig = { text: string } | { why: string };

const PACKAGE = "@lesomnus/nox-studio";
const MODE = "frameNetwork";
const HOSTS = "frameHosts";
const SETUP = "setup";

const quoted = (text: string, quote: string) => `${quote}${text}${quote}`;

const hasComment = (code: string) =>
  /\/[/*]/.test(code.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, ""));

/** The lines to write by hand. */
export const linesFor = (edit: ConfigEdit) =>
  "setup" in edit
    ? `${SETUP}: "${edit.setup}",`
    : [
        `${MODE}: "${edit.mode}",`,
        ...(edit.hosts
          ? [`${HOSTS}: [${edit.hosts.map((h) => `"${h}"`).join(", ")}],`]
          : []),
      ].join("\n");
/** The same where the environment decides. */
export const variablesFor = ({ mode, hosts }: FrameNetwork) =>
  [
    `NOX_STUDIO_FRAME_NETWORK=${mode}`,
    ...(mode === "listed" ? [`NOX_STUDIO_FRAME_HOSTS=${hosts.join(",")}`] : []),
  ].join(" ");

/** A configuration for a project that has none. */
export function newConfig(edit: ConfigEdit, typed: boolean) {
  const body = `{\n${linesFor(edit).replace(/^/gm, "  ")}\n}`;
  return typed
    ? `import { defineConfig } from "${PACKAGE}";\n\nexport default defineConfig(${body});\n`
    : `export default ${body};\n`;
}

/** The object that is exported, if nothing but its own text says what is in it. */
function configIn(
  ts: typeof TS,
  file: TS.SourceFile,
): TS.ObjectLiteralExpression | string {
  const own = new Set<string>();
  let exported: TS.Expression | undefined;
  for (const statement of file.statements) {
    if (
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === PACKAGE
    ) {
      const names = statement.importClause?.namedBindings;
      if (names && ts.isNamedImports(names))
        for (const { name, propertyName } of names.elements)
          if ((propertyName ?? name).text === "defineConfig")
            own.add(name.text);
    }
    if (ts.isExportAssignment(statement) && !statement.isExportEquals)
      exported = statement.expression;
  }
  const bare = (node: TS.Expression): TS.Expression =>
    ts.isParenthesizedExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isAsExpression(node)
      ? bare(node.expression)
      : node;
  if (!exported) return "it has no default export";
  let value = bare(exported);
  if (
    ts.isCallExpression(value) &&
    ts.isIdentifier(value.expression) &&
    own.has(value.expression.text) &&
    value.arguments.length === 1
  )
    value = bare(value.arguments[0]);
  return ts.isObjectLiteralExpression(value)
    ? value
    : "it computes what it exports";
}

/**
 * Writes an option into a configuration, and changes nothing else in it. Only an
 * object that is written out can be edited: anything that is computed may mean something else
 * tomorrow, or belong to somebody else.
 */
export function editConfig(
  ts: typeof TS,
  source: string,
  name: string,
  edit: ConfigEdit,
  format: Format = {},
): EditedConfig {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const { parseDiagnostics } = file as unknown as {
    parseDiagnostics?: readonly unknown[];
  };
  if (parseDiagnostics?.length) return { why: "it has a syntax error" };
  const object = configIn(ts, file);
  if (typeof object === "string") return { why: object };

  const nameOf = (member: TS.ObjectLiteralElementLike) =>
    member.name &&
    (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name))
      ? member.name.text
      : undefined;
  const { properties } = object;
  if (properties.some((p) => ts.isSpreadAssignment(p)))
    return { why: "it takes a part of its values from another object" };
  if (properties.some((p) => p.name && ts.isComputedPropertyName(p.name)))
    return { why: "it computes the name of an option" };
  const valueOf = (wanted: string) => {
    const all = properties.filter((p) => nameOf(p) === wanted);
    if (!all.length) return undefined;
    const [only] = all;
    return all.length === 1 && ts.isPropertyAssignment(only)
      ? only.initializer
      : null;
  };
  const text = (node: TS.Node): node is TS.StringLiteral =>
    ts.isStringLiteral(node);
  const { mode, hosts } =
    "setup" in edit ? { mode: undefined, hosts: undefined } : edit;
  if ("setup" in edit && valueOf(SETUP) !== undefined)
    return { why: `it has a ${SETUP} already` };
  const oldMode = valueOf(MODE);
  if (oldMode === null || (oldMode && !text(oldMode)))
    return { why: `it computes ${MODE}` };
  const oldHosts = valueOf(HOSTS);
  if (
    oldHosts === null ||
    (oldHosts &&
      !(ts.isArrayLiteralExpression(oldHosts) && oldHosts.elements.every(text)))
  )
    return { why: `it computes ${HOSTS}` };
  const list = oldHosts as TS.ArrayLiteralExpression | undefined;

  // The way the file is written already.
  const strings: string[] = [];
  const visit = (node: TS.Node) => {
    if (text(node)) strings.push(source[node.getStart(file)]);
    node.forEachChild(visit);
  };
  visit(file);
  const quote = strings[0] ?? (format.singleQuote ? "'" : '"');
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const width = format.printWidth ?? 80;
  const lineStart = (at: number) => source.lastIndexOf("\n", at - 1) + 1;
  const indentAt = (at: number) =>
    /^[\t ]*/.exec(source.slice(lineStart(at)))![0];
  const step =
    (format.useTabs ?? /^\t/m.test(source))
      ? "\t"
      : " ".repeat(format.tabWidth ?? 2);
  const wide = (line: string) =>
    line.replaceAll("\t", " ".repeat(format.tabWidth ?? 2)).length > width;
  const start = object.getStart(file);
  const first = properties[0];
  const last = properties.at(-1);
  const inner = first ? indentAt(first.getStart(file)) : indentAt(start) + step;
  const comma = format.trailingComma === "none" ? "" : ",";
  /** The hosts as an array, on one line if there is room. */
  const printed = (all: readonly string[], indent: string) => {
    const items = all.map((host) => quoted(host, quote));
    const line = `[${items.join(", ")}]`;
    return wide(`${indent}${HOSTS}: ${line},`)
      ? `[${newline}${items.map((item) => indent + step + item).join(`,${newline}`)}${comma}${newline}${indent}]`
      : line;
  };

  const changes: { start: number; end: number; text: string }[] = [];
  const added: string[] = [];
  if ("setup" in edit) added.push(`${SETUP}: ${quoted(edit.setup, quote)}`);
  if (mode === undefined) {
    // Nothing about the network.
  } else if (!oldMode) added.push(`${MODE}: ${quoted(mode, quote)}`);
  else if (oldMode.text !== mode)
    changes.push({
      start: oldMode.getStart(file),
      end: oldMode.end,
      text: quoted(mode, source[oldMode.getStart(file)]),
    });
  if (hosts && !list) added.push(`${HOSTS}: ${printed(hosts, inner)}`);
  else if (hosts && list) {
    const known = list.elements.map((e) => (e as TS.StringLiteral).text);
    const fresh = hosts.filter((host) => !known.includes(host));
    const end = list.elements.at(-1)?.end;
    const from = list.getStart(file);
    const broken = source.slice(from, list.elements[0]?.getStart(file));
    const items = fresh.map((host) => quoted(host, quote));
    if (fresh.length && end === undefined)
      changes.push({
        start: from,
        end: list.end,
        text: printed(fresh, indentAt(from)),
      });
    else if (fresh.length && broken.includes("\n")) {
      const indent = indentAt(list.elements[0].getStart(file));
      changes.push({
        start: end!,
        end: end!,
        text: items.map((item) => `,${newline}${indent}${item}`).join(""),
      });
    } else if (fresh.length) {
      const line = source.slice(lineStart(from)).split(/\r?\n/)[0];
      const plain = source.slice(from, list.end);
      // Comments stay where they are.
      if (
        wide(line + items.map((i) => `, ${i}`).join("")) &&
        !hasComment(plain)
      )
        changes.push({
          start: from,
          end: list.end,
          text: printed([...known, ...fresh], indentAt(from)),
        });
      else
        changes.push({
          start: end!,
          end: end!,
          text: items.map((item) => `, ${item}`).join(""),
        });
    }
  }
  if (added.length) {
    const outer = indentAt(start);
    const multiline = first
      ? source.slice(start, first.getStart(file)).includes("\n")
      : false;
    if (!first || !last) {
      if (source.slice(start + 1, object.end - 1).trim())
        return { why: "it has nothing but a comment" };
      changes.push({
        start,
        end: object.end,
        text: `{${newline}${added.map((a) => `${inner}${a}`).join(`,${newline}`)}${comma}${newline}${outer}}`,
      });
    } else if (multiline) {
      const trailing = properties.hasTrailingComma;
      if (!trailing)
        changes.push({ start: last.end, end: last.end, text: "," });
      // Below a comment that belongs to the last option.
      const close = object.end - 1;
      const shared = /\S/.test(source.slice(lineStart(close), close));
      const at = shared ? close : lineStart(close);
      changes.push({
        start: at,
        end: at,
        text:
          (shared ? newline : "") +
          added.map((a) => inner + a).join(`,${newline}`) +
          (trailing ? "," : "") +
          newline,
      });
    } else {
      const members = properties.map((p) => p.getText(file));
      const now = [...members, ...added];
      const line =
        source.slice(lineStart(start), start) + `{ ${now.join(", ")} }`;
      const comments = hasComment(source.slice(start, object.end));
      const fits = !wide(line + source.slice(object.end).split(/\r?\n/)[0]);
      // Everything else in it is on this line, so the edits above move with it.
      if (!fits && !comments && !changes.length)
        changes.push({
          start,
          end: object.end,
          text: `{${newline}${now.map((m) => `${outer}${step}${m}`).join(`,${newline}`)}${comma}${newline}${outer}}`,
        });
      else
        changes.push({
          start: last.end,
          end: last.end,
          text: added.map((a) => `, ${a}`).join(""),
        });
    }
  }
  let result = source;
  for (const { start, end, text } of changes.sort((a, b) => b.start - a.start))
    result = result.slice(0, start) + text + result.slice(end);
  return { text: result };
}
