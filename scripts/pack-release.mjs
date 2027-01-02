// The two archives that an app installs from a release on GitHub. Run `npm run build` first.
//
//   node scripts/pack-release.mjs <directory> [--version 0.1.5] [--servers <directory>]
//
// The names have no version, so that an app goes to another release by changing the tag in the
// address. `--servers` is for `packStudio`.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { packDirectory, packStudio, writeInstalling } from "./pack-studio.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { version: { type: "string" }, servers: { type: "string" } },
});
const [directory] = positionals;
if (!directory) throw new Error("Name the directory for the archives.");
if (values.version && !/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(values.version))
  throw new Error(`“${values.version}” is not a version.`);
const to = resolve(directory);
const servers = values.servers && resolve(values.servers);

/** Nox as `npm pack` has it, with the version of the release, also in its guide. */
async function packNox(destination) {
  const archive = await packDirectory(root, destination);
  if (!values.version) return archive;
  const stage = await mkdtemp(join(tmpdir(), "nox-package-"));
  try {
    execFileSync("tar", ["-xzf", archive, "-C", stage]);
    await rm(archive);
    const path = join(stage, "package/package.json");
    const manifest = JSON.parse(await readFile(path, "utf8"));
    manifest.version = values.version;
    await writeFile(path, JSON.stringify(manifest, null, 2) + "\n");
    await writeInstalling(
      join(stage, "package/docs/studio.md"),
      values.version,
    );
    return await packDirectory(join(stage, "package"), destination);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

await mkdir(to, { recursive: true });
const archives = {
  "nox.tgz": await packNox(to),
  "nox-studio.tgz": await packStudio(to, {
    version: values.version,
    servers,
  }),
};
const sums = [];
for (const [name, archive] of Object.entries(archives)) {
  const path = join(to, name);
  await rename(archive, path);
  const sum = createHash("sha256").update(await readFile(path));
  sums.push(`${sum.digest("hex")}  ${name}\n`);
  console.log(path);
}
await writeFile(join(to, "SHA256SUMS"), sums.join(""));
