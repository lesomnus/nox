// The programs of the edit server that came with the package. `scripts/pack-studio.mjs` puts them
// there, and a checkout has none. Nothing here depends on where this file is among its siblings,
// because the package has it compiled into others.
import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const home = fileURLToPath(new URL("../server/prebuilt", import.meta.url));
const exe = process.platform === "win32" ? ".exe" : "";

/** What the directories are called, such as `linux-arm64`. */
export const platform = `${process.platform}-${process.arch}`;

/** The computers that the package has programs for. */
export function platforms(from = home) {
  return existsSync(from) ? readdirSync(from).sort() : [];
}

/** The path of a program for this computer, such as `nox-studio-server`, if there is one. */
export function bundled(name, from = home) {
  const path = join(from, platform, name + exe);
  if (!existsSync(path)) return undefined;
  try {
    accessSync(path, constants.X_OK);
  } catch {
    // Some tools that unpack an archive drop this.
    chmodSync(path, 0o755);
  }
  return path;
}
