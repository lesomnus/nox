// `node build-part.mjs page <directory>` builds the page of Studio. In its place, `frame` is what
// runs a screen, `nox` is Nox as the screens of this repository import it, and `server` is what the
// package starts, which Vite would otherwise compile file by file at every start. It runs in a process of its own, because Vite reads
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
/** The package says that its modules only export, which is true of Nox but not of Studio. */
const sideEffects = {
  name: "nox-studio-side-effects",
  // `source` does only export, and its half that the page does not use needs all of TypeScript.
  transform: (_, id) =>
    /\/apps\/studio\/src\/(?!source\/)/.test(id)
      ? { moduleSideEffects: true }
      : null,
};
/** All of it would come along with one function from a file of `source` that uses it. */
const noTypeScript = {
  name: "nox-studio-no-typescript",
  generateBundle(_, bundle) {
    const parts = Object.values(bundle).flatMap((c) =>
      Object.keys(c.modules ?? {}),
    );
    if (parts.some((id) => /\/node_modules\/typescript\//.test(id)))
      this.error("The browser would load all of TypeScript.");
  },
};
/** Vite serves the result as a module of its own, and takes this out of what it builds. */
const hot = {
  name: "nox-studio-hot",
  enforce: "pre",
  transform: (code) =>
    code.includes("import.meta.hot")
      ? { code: code.replaceAll("import.meta.hot", "__nox_hot__"), map: null }
      : null,
  renderChunk: (code) => ({
    code: code.replaceAll("__nox_hot__", "import.meta.hot"),
    map: null,
  }),
};
const parts = {
  page: (outDir) => ({
    ...shared,
    root: at(".."),
    configFile: false,
    publicDir: false,
    base: "/__nox/page/",
    plugins: [
      sideEffects,
      noTypeScript,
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
  frame: (outDir) => ({
    ...shared,
    root: at(".."),
    configFile: false,
    publicDir: false,
    plugins: [sideEffects, noTypeScript, hot],
    build: {
      ...shared.build,
      outDir,
      target: "es2022",
      minify: false,
      modulePreload: false,
      rollupOptions: {
        preserveEntrySignatures: "allow-extension",
        input: {
          start: at("../src/frame/start.ts"),
          main: at("../src/frame/main.tsx"),
          "jsx-dev-runtime": at("../src/frame/jsx-dev-runtime.ts"),
          // These have to run before `react-dom`, which is not part of the files.
          light: at("../src/client/light-react.ts"),
          hook: at("../src/frame/hook.ts"),
        },
        // The React of the app, and what depends on the app.
        external: (id) => /^(@|react|\/@react-refresh$)/.test(id),
        output: {
          entryFileNames: "[name].js",
          chunkFileNames: "[name].js",
          hoistTransitiveImports: false,
        },
      },
    },
  }),
  server: (outDir) => ({
    ...shared,
    root: at(".."),
    configFile: false,
    publicDir: false,
    build: {
      ...shared.build,
      outDir,
      ssr: true,
      target: "node22",
      minify: false,
      rollupOptions: {
        input: { project: at("project.ts"), scan: at("scan.ts") },
        output: {
          entryFileNames: "[name].mjs",
          chunkFileNames: "built-[name].mjs",
        },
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
