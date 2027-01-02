// Packs Nox Studio as a package of its own, `@lesomnus/nox-studio`. Nothing here ends up in the
// package of Nox. `node scripts/pack-studio.mjs [directory]` writes the archive there. For those that
// an app installs from a release, see `pack-release.mjs`.
import { execFileSync } from "node:child_process";
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = async (path) => JSON.parse(await readFile(path, "utf8"));

/** Everything Studio runs on, at the same place as in the repository. */
const PARTS = [
  "apps/studio/README.md",
  "apps/studio/agent",
  "apps/studio/index.html",
  "apps/studio/package",
  "apps/studio/server",
  "apps/studio/src",
  "apps/studio/vite",
  "docs/component-composition.md",
  "docs/studio.md",
  // The names of the design tokens. This is all Studio takes from the inside of Nox.
  "src/primitives/tokens.ts",
  "tooling/catalog",
];
const LEFT_OUT =
  /\.test\.tsx?$|\/tests$|\/server\/(target|prebuilt)$|\/harness\.tsx$/;

/** Where the commands that install a release are, in the repository and in the archives. */
export const INSTALL_GUIDES = [
  "docs/studio.md",
  "apps/studio/package/README.md",
];
const INSTALLED = /^VERSION=studio-v(.+)$/gm;

/**
 * The versions that a guide installs.
 * @param {string} text
 */
export const installedBy = (text) =>
  [...text.matchAll(INSTALLED)].map(([, version]) => version);

/**
 * A guide that installs another version, so that an archive names itself.
 * @param {string} text
 * @param {string} version
 */
export function installing(text, version) {
  if (!installedBy(text).length)
    throw new Error("The guide has no line with VERSION=studio-v….");
  return text.replace(INSTALLED, `VERSION=studio-v${version}`);
}

/**
 * @param {string} path
 * @param {string} version
 */
export const writeInstalling = async (path, version) =>
  writeFile(path, installing(await readFile(path, "utf8"), version));

/**
 * @typedef {object} Options
 * @property {string} [version] Default: the one of Nox in this repository.
 * @property {string} [servers] A directory with one for each platform, such as `linux-arm64`, that has
 * the programs of the edit server. Without it, the first start of Studio builds them with Rust.
 */

/**
 * Writes the content of the package into an empty directory.
 * @param {string} directory
 * @param {Options} [options]
 */
export async function stageStudio(directory, { version, servers } = {}) {
  const nox = await read(join(root, "package.json"));
  const studio = await read(join(root, "apps/studio/package/package.json"));
  const { devDependencies: dev } = nox;
  for (const part of PARTS)
    await cp(join(root, part), join(directory, part), {
      recursive: true,
      filter: (from) => !LEFT_OUT.test(from.replaceAll("\\", "/")),
    });
  await rm(join(directory, "apps/studio/package/package.json"));
  if (servers) {
    const prebuilt = join(directory, "apps/studio/server/prebuilt");
    await cp(servers, prebuilt, { recursive: true });
    for (const file of await readdir(prebuilt, { recursive: true }))
      if (/nox-studio-\w+$/.test(file))
        await chmod(join(prebuilt, file), 0o755);
  }
  const build = (part, name = part) => {
    const to = join(directory, "apps/studio", name);
    execFileSync(
      process.execPath,
      [join(root, "apps/studio/vite/build-part.mjs"), part, to],
      {
        env: { ...process.env, NODE_ENV: "production" },
        stdio: ["ignore", "ignore", "inherit"],
      },
    );
    return to;
  };
  // The browser loads these instead of a module for each file of `apps/studio/src`.
  build("page");
  build("frame");
  // Beside its sources, because it finds other files from there.
  const built = build("server", "built");
  await cp(built, join(directory, "apps/studio/vite"), { recursive: true });
  await rm(built, { recursive: true });
  if (version)
    for (const path of INSTALL_GUIDES)
      await writeInstalling(join(directory, path), version);
  await cp(
    join(directory, "apps/studio/package/README.md"),
    join(directory, "README.md"),
  );
  const own = version ?? nox.version;
  const manifest = {
    ...studio,
    // One version for both. Studio explains at its start what another Nox lacks.
    version: own,
    peerDependencies: {
      ...studio.peerDependencies,
      // The only range that has a prerelease.
      [nox.name]: "*",
      react: nox.peerDependencies.react,
      "react-dom": nox.peerDependencies["react-dom"],
      // Only the assistant needs these.
      "@anthropic-ai/claude-agent-sdk": dev["@anthropic-ai/claude-agent-sdk"],
      "@modelcontextprotocol/client": dev["@modelcontextprotocol/client"],
    },
  };
  // Reads the types of the app's components. The app may have TypeScript 7, which has no API.
  manifest.dependencies = { typescript: dev.typescript };
  await writeFile(
    join(directory, "package.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  // Studio's own sources are compiled by the Vite of the app.
  await writeFile(
    join(directory, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        jsx: "react-jsx",
      },
    }) + "\n",
  );
}

/** Packs a directory, and returns the path of the archive. */
export async function packDirectory(directory, destination) {
  await mkdir(destination, { recursive: true });
  const [{ filename }] = JSON.parse(
    execFileSync(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["pack", "--ignore-scripts", "--json", "--pack-destination", destination],
      {
        cwd: directory,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "inherit"],
      },
    ),
  );
  return join(destination, basename(filename));
}

/**
 * Returns the path of the archive.
 * @param {string} destination
 * @param {Options} [options]
 */
export async function packStudio(destination, options) {
  const stage = await mkdtemp(join(tmpdir(), "nox-studio-package-"));
  try {
    await stageStudio(stage, options);
    return await packDirectory(stage, destination);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(await packStudio(resolve(process.argv[2] ?? ".")));
