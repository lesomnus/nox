#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const USAGE = `nox-studio [screen] [options]
nox-studio mcp [--config]

  screen            TSX file to start with
  --config <file>   Default: nox-studio.config.{ts,mts,js,mjs} in this directory, if there is one
  --port <port>     Default: 6010, or the next free one
  --help

mcp connects an AI agent to the Studio of this project, over standard input and output. With
--config it prints the entry for the configuration of an MCP client.

NOX_STUDIO_SERVER names a built edit server. Without it, the first start needs Rust.`;

function options() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        config: { type: "string" },
        port: { type: "string" },
        help: { type: "boolean" },
      },
    });
  } catch (e) {
    console.error(`${e.message}\n\n${USAGE}`);
    process.exit(2);
  }
}

if (process.argv[2] === "mcp") {
  process.argv.splice(2, 1);
  await import("../agent/mcp.mjs");
} else await start();

/**
 * Studio is written in TypeScript, which Node does not read inside node_modules. `runnerImport` of
 * Vite does, but it closes behind itself, and a later `import()` fails. The assistant loads its SDK
 * like that, with the first chat.
 */
async function load(url) {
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

async function start() {
  const { values, positionals } = options();
  if (values.help) {
    console.log(USAGE);
    process.exit();
  }
  try {
    const { createServer } = await import("vite");
    const module = await load(new URL("../vite/project.ts", import.meta.url));
    const config = await module.projectConfig({
      directory: process.cwd(),
      config: values.config,
      screen: positionals[0],
      port: values.port === undefined ? undefined : Number(values.port),
    });
    const server = await createServer(config);
    await server.listen();
    server.printUrls();
    const stop = () => void server.close().finally(() => process.exit());
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
