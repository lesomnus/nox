import { readdirSync, readFileSync } from "node:fs";
import type { Plugin } from "vite";

const FACE = /@font-face\s*\{[^}]*\}\s*/g;
const INLINE = /url\(\s*["']?data:font\/woff2;base64,([^"')]+)["']?\s*\)/g;

/** The files that the font packages have, by what is in them. */
function fontFiles() {
  const files = new Map<string, string>();
  for (const name of ["geist", "geist-mono"]) {
    const directory = new URL(
      `../node_modules/@fontsource-variable/${name}/files/`,
      import.meta.url,
    );
    for (const file of readdirSync(directory))
      files.set(readFileSync(new URL(file, directory), "base64"), file);
  }
  return files;
}

/**
 * Vite puts every font of a library into its style sheet. A page whose policy has `font-src 'self'`
 * refuses each of them as it reads the sheet, used or not. This writes them as files, and a second
 * sheet without them for apps with fonts of their own.
 */
export const styleFiles = (): Plugin => ({
  name: "nox-style-files",
  enforce: "post",
  generateBundle(_, bundle) {
    const sheet = bundle["style.css"];
    if (sheet?.type !== "asset") return;
    const known = fontFiles();
    const css = String(sheet.source);
    sheet.source = css.replace(INLINE, (_, content: string) => {
      const file = known.get(content);
      if (!file) this.error("A font of the style sheet is in no package.");
      const fileName = `fonts/${file}`;
      if (!bundle[fileName])
        this.emitFile({
          type: "asset",
          fileName,
          source: Buffer.from(content, "base64"),
        });
      return `url(./${fileName})`;
    });
    this.emitFile({
      type: "asset",
      fileName: "fonts/LICENSE",
      source: readFileSync(
        new URL(
          "../node_modules/@fontsource-variable/geist/LICENSE",
          import.meta.url,
        ),
      ),
    });
    this.emitFile({
      type: "asset",
      fileName: "style-core.css",
      source: css.replace(FACE, ""),
    });
  },
});
