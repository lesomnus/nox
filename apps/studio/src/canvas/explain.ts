import type { Importer } from "../../vite/links";

/** What Chromium, Firefox and Safari say about an import of something that is not exported. */
const wordings = [
  /module '(?<module>[^']+)' does not provide an export named '(?<name>[^']+)'/,
  /module ['"](?<module>[^'"]+)['"] (?:doesn't|does not) provide an export named: ['"](?<name>[^'"]+)['"]/,
  /Importing binding name '(?<name>[^']+)' is not found/,
];
export function missingExport(message: string) {
  for (const wording of wordings) {
    const { module = "", name } = wording.exec(message)?.groups ?? {};
    // A browser can give the address with the origin of the frame.
    if (name) return { module: module.replace(/^https?:\/\/[^/]+/, ""), name };
  }
}

const fileOf = (path: string) => path.split(/[?#]/)[0].split("/").at(-1)!;
/** Says which import of which file is wrong, where the browser only names the other module. */
export async function explainLoad(
  message: string,
  screen: string,
): Promise<{ message: string; line?: number }> {
  const missing = missingExport(message);
  if (!missing) return { message };
  const query = new URLSearchParams(missing);
  const found: Importer | null = await fetch(`/__nox/screen/importer?${query}`)
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null);
  const { module, name } = missing;
  const what = name === "default" ? "no default export" : `no export “${name}”`;
  if (!found)
    return { message: `${fileOf(module) || "A module"} has ${what}.` };
  const { from, path, line } = found;
  return path === screen
    ? { message: `“${from}” has ${what}. ${fileOf(path)} imports it.`, line }
    : {
        message: `“${from}” has ${what}. ${fileOf(path)} imports it in line ${line}.`,
      };
}
