import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Studio is written in TypeScript, which Node does not read inside node_modules. `runnerImport` of
 * Vite does, but it closes behind itself, and a later `import()` fails. The assistant loads its SDK
 * like that, with the first chat.
 */
export async function load(url) {
  // The package has it compiled, because this takes seconds. See `build-part.mjs`.
  const built = new URL(url.href.replace(/\.ts$/, ".mjs"));
  if (existsSync(built)) return import(built.href);
  const { createRunnableDevEnvironment, resolveConfig } = await import("vite");
  const config = await resolveConfig(
    {
      configFile: false,
      envDir: false,
      cacheDir: process.cwd(),
      environments: {
        studio: {
          consumer: "server",
          dev: { moduleRunnerTransform: true },
          resolve: { external: true, mainFields: [], conditions: ["node"] },
        },
      },
    },
    "serve",
  );
  const environment = createRunnableDevEnvironment("studio", config, {
    runnerOptions: { hmr: { logger: false } },
    hot: false,
  });
  await environment.init();
  return environment.runner.import(fileURLToPath(url));
}
