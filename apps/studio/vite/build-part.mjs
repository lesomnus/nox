// `node build-part.mjs page <directory>` builds the page of Studio, and `nox` in its place Nox as
// the screens of this repository import it. It runs in a process of its own, because Vite reads
// from the environment whether React is the one for production.
import { readdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, defaultClientConditions } from "vite";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const shared = {
  logLevel: "error",
  build: { emptyOutDir: true, chunkSizeWarningLimit: 1e6 },
};
const parts = {
  page: (outDir) => ({
    ...shared,
    root: at(".."),
    configFile: false,
    publicDir: false,
    base: "/__nox/page/",
    plugins: [
      {
        name: "nox-studio-side-effects",
        // The package says that its modules only export, which is true of Nox but not of Studio.
        transform: (_, id) =>
          id.includes("/apps/studio/src/") ? { moduleSideEffects: true } : null,
      },
      {
        name: "nox-studio-ink",
        enforce: "pre",
        // See `src/ink.tsx`.
        resolveId: (id, from) =>
          id.endsWith("/ink-sparkle/ink-sparkle") && from
            ? at("../src/ink.tsx")
            : null,
      },
    ],
    resolve: { conditions: ["nox-source", ...defaultClientConditions] },
    build: {
      ...shared.build,
      outDir,
      manifest: "manifest.json",
      target: "es2022",
      modulePreload: false,
      rollupOptions: {
        input: at("../src/main.tsx"),
        // Only the frame uses it, whose modules Vite serves.
        external: ["/@react-refresh"],
      },
    },
  }),
  nox: (outDir) => ({
    ...shared,
    root: at("../../.."),
    configFile: at("../../../vite.config.ts"),
    build: { ...shared.build, outDir },
  }),
};

/** Deletes what Vite wrote for code that did not make it into the page, such as workers. */
async function sweep(directory) {
  const manifest = JSON.parse(
    await readFile(join(directory, "manifest.json"), "utf8"),
  );
  const queue = Object.values(manifest)
    .filter((entry) => entry.isEntry)
    .flatMap(({ file, css = [] }) => [file, ...css]);
  const assets = (await readdir(join(directory, "assets"))).map(
    (name) => `assets/${name}`,
  );
  const used = new Set(queue);
  for (const file of queue) {
    if (!/\.(js|css)$/.test(file)) continue;
    const text = await readFile(join(directory, file), "utf8");
    for (const other of assets)
      if (!used.has(other) && text.includes(other.slice("assets/".length))) {
        used.add(other);
        queue.push(other);
      }
  }
  await Promise.all(
    assets.filter((a) => !used.has(a)).map((a) => rm(join(directory, a))),
  );
}

const [part, directory] = process.argv.slice(2);
// Others may start Studio at the same time, and must not find half of it.
const unfinished = `${directory}.${process.pid}`;
try {
  await build(parts[part](unfinished));
  if (part === "page") await sweep(unfinished);
  await rename(unfinished, directory);
} catch (e) {
  await rm(unfinished, { recursive: true, force: true });
  // Somebody else was faster.
  if (!["ENOTEMPTY", "EEXIST"].includes(e.code)) throw e;
}
