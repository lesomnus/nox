#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { load } from "../vite/load.mjs";

const USAGE = `nox-studio [screen] [options]
nox-studio mcp [--project-config <file>] [--config]

  screen            TSX file to start with
  --config <file>   Default: nox-studio.config.{ts,mts,js,mjs} in this directory, if there is one
  --port <port>     Default: 6010, or the next free one. 0 is any free port
  --version         Of Studio, and of the Nox that the app has
  --help

mcp connects an AI agent to the Studio of this project, over standard input and output. With
--config it prints the entry for the configuration of an MCP client. If Studio was started with
--config <file>, mcp finds it with --project-config <file>.

The package has a built edit server for the usual computers. On another one the first start compiles
it, which needs Rust. NOX_STUDIO_SERVER names one that is built already.`;

function options() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        config: { type: "string" },
        port: { type: "string" },
        version: { type: "boolean" },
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

async function start() {
  const { values, positionals } = options();
  if (values.help) {
    console.log(USAGE);
    process.exit();
  }
  const project = () => load(new URL("../vite/project.ts", import.meta.url));
  if (values.version) {
    const own = new URL("../../../package.json", import.meta.url);
    console.log(
      `nox-studio ${JSON.parse(await readFile(own, "utf8")).version}`,
    );
    try {
      const nox = await (await project()).noxOf(process.cwd(), values.config);
      if (nox) console.log(`@lesomnus/nox ${nox}`);
    } catch (e) {
      // The first line is what somebody needs to say what does not work here.
      console.error(e instanceof Error ? e.message : e);
    }
    process.exit();
  }
  try {
    const { createServer } = await import("vite");
    const module = await project();
    const config = await module.projectConfig({
      directory: process.cwd(),
      config: values.config,
      screen: positionals[0],
      port: values.port,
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
