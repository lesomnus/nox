// Packs Nox Studio as a package of its own, `@lesomnus/nox-studio`. Nothing here ends up in the
// package of Nox. `node scripts/pack-studio.mjs [directory]` writes the archive there.
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
  // The names of the design tokens. This is all Studio takes from the inside of Nox.
  "src/primitives/tokens.ts",
  "tooling/catalog",
];
const LEFT_OUT = /\.test\.tsx?$|\/tests$|\/server\/target$|\/harness\.tsx$/;

/** Writes the content of the package into an empty directory. */
export async function stageStudio(directory) {
  const nox = await read(join(root, "package.json"));
  const studio = await read(join(root, "apps/studio/package/package.json"));
  const { devDependencies: dev } = nox;
  for (const part of PARTS)
    await cp(join(root, part), join(directory, part), {
      recursive: true,
      filter: (from) => !LEFT_OUT.test(from.replaceAll("\\", "/")),
    });
  await rm(join(directory, "apps/studio/package/package.json"));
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
  await cp(
    join(root, "apps/studio/package/README.md"),
    join(directory, "README.md"),
  );
  const manifest = {
    ...studio,
    // One version for both. Studio explains at its start what another Nox lacks.
    version: nox.version,
    peerDependencies: {
      ...studio.peerDependencies,
      [nox.name]: `>=${nox.version.split(".")[0]}.0.0`,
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

/** Returns the path of the archive. */
export async function packStudio(destination) {
  const stage = await mkdtemp(join(tmpdir(), "nox-studio-package-"));
  try {
    await stageStudio(stage);
    await mkdir(destination, { recursive: true });
    const [{ filename }] = JSON.parse(
      execFileSync(
        process.platform === "win32" ? "npm.cmd" : "npm",
        [
          "pack",
          "--ignore-scripts",
          "--json",
          "--pack-destination",
          destination,
        ],
        { cwd: stage, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
      ),
    );
    return join(destination, basename(filename));
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(await packStudio(resolve(process.argv[2] ?? ".")));
