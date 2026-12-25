#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const USAGE = `nox-studio [screen] [options]

  screen            TSX file to start with
  --config <file>   Default: nox-studio.config.{ts,mts,js,mjs} in this directory, if there is one
  --port <port>     Default: 6010, or the next free one
  --help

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

const { values, positionals } = options();
if (values.help) {
  console.log(USAGE);
  process.exit();
}
try {
  const { createServer, runnerImport } = await import("vite");
  // Studio is written in TypeScript, which Node does not read inside node_modules.
  const { module } = await runnerImport(
    fileURLToPath(new URL("../vite/project.ts", import.meta.url)),
  );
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
