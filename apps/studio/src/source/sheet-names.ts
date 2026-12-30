/* How code names the classes of a CSS Module. The dev server reads it as well. */
const imports =
  /\bimport\s+(?:\*\s*as\s+)?([\w$]+)\s+from\s*(["'])([^"'\n]+\.module\.css)\2/g;
/** The style sheets that a file imports, by the names it has for them. */
export const sheetImports = (source: string) =>
  [...source.matchAll(imports)].map(
    ([, name, , module]) => [name, module] as const,
  );
/** The style sheets that a file imports without a name, which are plain CSS. */
export const plainImports = (source: string) =>
  [...source.matchAll(/\bimport\s*(["'])([^"'\n]+\.css)\1/g)].map(
    ([, , module]) => module,
  );
const quoted = (name: string) => name.replace(/\$/g, "\\$&");
/** What a code says after the name of a style sheet: `.card` or `["card"]`. */
export const classesIn = (code: string, name: string) =>
  [
    ...code.matchAll(
      new RegExp(
        `(?<![\\w$.])${quoted(name)}(?:\\??\\.([\\w$]+)|(?:\\?\\.)?\\[\\s*(["'])([^"'\\n]+)\\2\\s*\\])`,
        "g",
      ),
    ),
  ].map(([, plain, , text]) => plain ?? text);

/** Whether a file is a style sheet that Studio reads. Sass and Less are not. */
export const isSheet = (file: string | undefined) => !!file?.endsWith(".css");
/** Whether a style sheet is a CSS Module. The classes of any other one are the same everywhere. */
export const isModule = (file: string | undefined) =>
  !!file?.endsWith(".module.css");
/** The classes that the selectors of a style sheet name, also one with a syntax error. */
export function classesOfSheet(css: string): string[] {
  const text = css
    .replace(/\/\*[^]*?(?:\*\/|$)/g, " ")
    .replace(/(["'])(?:\\.|(?!\1)[^\\\n])*\1/g, "''")
    .replace(/\burl\([^)]*\)/g, "url()");
  const selectors = [...text.matchAll(/([^{};]*)\{/g)]
    .map(([, prelude]) => prelude.trim())
    .filter((prelude) => !prelude.startsWith("@"));
  return [
    ...new Set(
      selectors.flatMap((s) =>
        [...s.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map(([, name]) => name),
      ),
    ),
  ];
}
