/* How code names the classes of a CSS Module. The dev server reads it as well. */
const imports =
  /\bimport\s+(?:\*\s*as\s+)?([\w$]+)\s+from\s*(["'])([^"'\n]+\.module\.css)\2/g;
/** The style sheets that a file imports, by the names it has for them. */
export const sheetImports = (source: string) =>
  [...source.matchAll(imports)].map(
    ([, name, , module]) => [name, module] as const,
  );
const quoted = (name: string) => name.replace(/\$/g, "\\$&");
/** What a code says after the name of a style sheet: `.card` or `["card"]`. */
export const classesIn = (code: string, name: string) =>
  [
    ...code.matchAll(
      new RegExp(
        `(?<![\\w$.])${quoted(name)}(?:\\.([\\w$]+)|\\[\\s*(["'])([^"'\\n]+)\\2\\s*\\])`,
        "g",
      ),
    ),
  ].map(([, plain, , text]) => plain ?? text);

export const isSheet = (file: string | undefined) =>
  !!file?.endsWith(".module.css");
