import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const target =
  process.env.CARGO_TARGET_DIR ??
  fileURLToPath(new URL("../server/target", import.meta.url));
const COMMAND = "run npm run build:studio:server";

/** What Cargo noted next to a program: every source that it was built from. */
function sourcesOf(program: string) {
  const notes = `${program.replace(/\.exe$/, "")}.d`;
  if (!existsSync(notes)) return [];
  const [, list = ""] = readFileSync(notes, "utf8").split(/:\s(.*)/s);
  // A space in a path has a backslash in front of it.
  return (list.match(/(?:\\ |\S)+/g) ?? []).map((path) =>
    path.replaceAll("\\ ", " "),
  );
}

/**
 * Why the tests cannot use the programs that were built, or nothing. Cargo would build them again
 * in the middle of a test, which then only says that it took too long.
 */
export function whyNotBuilt(directory = join(resolve(target), "debug")) {
  if (process.env.NOX_STUDIO_SERVER) return;
  const exe = process.platform === "win32" ? ".exe" : "";
  for (const name of ["nox-studio-server", "nox-studio-mcp"]) {
    const program = join(directory, name + exe);
    if (!existsSync(program)) return `The edit server is not built: ${COMMAND}`;
    const built = statSync(program).mtimeMs;
    const newer = sourcesOf(program).find(
      (path) => !existsSync(path) || statSync(path).mtimeMs > built,
    );
    if (newer)
      return `The edit server is older than its sources (${newer.slice(dirname(resolve(target)).length + 1)}): ${COMMAND}`;
  }
}
