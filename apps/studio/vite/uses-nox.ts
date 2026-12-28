import { glob, readFile } from "node:fs/promises";
import { join } from "node:path";

const SKIPPED = new Set(["node_modules", "dist", "build", "out", "coverage"]);
const SOURCE = /\.(css|less|s[ac]ss|[cm]?[jt]sx?)$/;
/** An import of Nox, in code or in a style sheet, and none of `@lesomnus/nox-studio`. */
export const importsNox = (code: string) =>
  /(\bfrom|\bimport|@import(\s+url\()?|\bimport\()\s*["']@lesomnus\/nox(\/[^"']*)?["']/.test(
    code,
  );

/**
 * Whether an app uses Nox. The package can be installed for Studio only, so this is about what the
 * files of the app import.
 */
export async function usesNox(root: string) {
  const files = glob("**/*", {
    cwd: root,
    exclude: (name) => SKIPPED.has(name) || /^\.[^./]/.test(name),
  });
  for await (const file of files) {
    if (!SOURCE.test(file)) continue;
    const code = await readFile(join(root, file), "utf8").catch(() => "");
    if (importsNox(code)) return true;
  }
  return false;
}
