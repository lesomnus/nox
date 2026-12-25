import { realpathSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin, ViteDevServer } from "vite";
import { AGENT_PREFIX, handleAgent } from "../agent/http";
import { AgentRunner } from "../agent/runner";
import { StudioClient } from "../src/client/client";
import type { ExecutionPolicy } from "../src/client/protocol";
import { useEditServer } from "./edit-server";
import { WorkingFiles } from "./preview";
import { isOwnPage, PREFIX, proxyRequest, proxyUpgrade } from "./proxy";
import { Screens } from "./screens";

export type StudioOptions = {
  /** Only TSX files below this directory can be edited. */
  workspace: string;
  /** The screen to start with. */
  screen: string;
  /** A directory of screens to offer in addition. */
  examples?: string;
  /** Where the edit server keeps its journal. Default: `.nox-studio` in the workspace. */
  stateDir?: string;
  /** When code of an AI session may run before it is committed. Default: `ask`. */
  executionPolicy?: ExecutionPolicy;
};

/** Editing these would change Studio under the hands of whoever does it. */
const own = ["agent", "server", "src", "tests", "vite"].map((name) =>
  fileURLToPath(new URL("../" + name, import.meta.url)),
);

/** Runs the edit server next to Vite and previews its working documents. */
export function noxStudio({
  workspace,
  screen,
  examples,
  stateDir,
  executionPolicy,
}: StudioOptions): Plugin[] {
  let files: WorkingFiles | undefined;
  let screens: Screens | undefined;
  let runner: AgentRunner | undefined;
  let close = async () => {};

  async function start(vite: ViteDevServer) {
    const { logger } = vite.config;
    const log = {
      info: (text: string) => logger.info(text, { timestamp: true }),
      error: (text: string) => logger.error(text, { timestamp: true }),
    };
    const root = realpathSync(workspace);
    const path = relative(root, realpathSync(screen)).split(sep).join("/");
    const { server, release } = await useEditServer({
      root,
      own,
      stateDir,
      executionPolicy,
      log,
    });
    const client = new StudioClient({
      // The address changes when the server is started again.
      url: () => server.current?.url ?? "http://127.0.0.1:0",
      token: () => server.current?.token ?? "",
      kind: "tool",
      label: "Vite",
    });
    close = async () => {
      files?.close();
      await runner?.close();
      await client.close({ end: true });
      await release();
    };
    try {
      await client.connect();
      const list = examples && realpathSync(examples);
      screens = await Screens.open(client, root, path, list);
      files = new WorkingFiles(vite, client, root, screens.current);
      await files.update();
      // Starts nothing before somebody chats.
      runner = new AgentRunner({
        server,
        stateDir: stateDir ? resolve(stateDir) : join(root, ".nox-studio"),
        log,
      });
      return { server, files, screens };
    } catch (e) {
      await close();
      throw e;
    }
  }

  const studio: Plugin = {
    name: "nox-studio",
    enforce: "pre",
    apply: "serve",
    resolveId(id) {
      if (id === "@screen") return files?.screenId;
    },
    load(id) {
      return files?.load(id);
    },
    hotUpdate({ file }) {
      // The edit server tells about these files, before and after they are written.
      if (files?.manages(file)) return [];
      files?.retry();
    },
    async configureServer(vite) {
      const { server, files, screens } = await start(vite);
      // Tells a page that it hears about changes from now on. See `keepFresh`.
      vite.ws.on("nox:connected", (_, page) => page.send("nox:connected"));
      vite.middlewares.use(PREFIX, (req, res) =>
        proxyRequest(req, res, server.current),
      );
      vite.httpServer?.on("upgrade", (req, socket, head) =>
        proxyUpgrade(req, socket, head, server.current),
      );
      vite.middlewares.use(
        AGENT_PREFIX,
        (req, res) => void handleAgent(req, res, runner!),
      );
      vite.middlewares.use("/__nox/screen", (_, res) =>
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            path: screens.current.path,
            revision: files.revision,
          }),
        ),
      );
      // Tells a page whether waiting for the edit server makes sense. `POST` starts it again.
      vite.middlewares.use("/__nox/edit-server", async (req, res) => {
        if (req.method !== "GET" && !(req.method === "POST" && isOwnPage(req)))
          return void res.writeHead(403).end();
        let error: string | undefined;
        if (req.method === "POST")
          await server.restart().catch((e: Error) => {
            error = e.message;
          });
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify({ status: server.status, error }));
      });
      vite.middlewares.use(
        "/__nox/screens",
        (req, res) =>
          void screens.handle(req, res, async () => {
            await files.show(screens.current);
            // Every page imports the screen under the same name.
            vite.moduleGraph.invalidateAll();
            vite.ws.send({ type: "full-reload" });
          }),
      );
    },
    closeBundle: () => close(),
  };
  const models: Plugin = {
    name: "nox-studio-model",
    enforce: "post",
    apply: "serve",
    transform(code, id) {
      const tail = files?.tail(id);
      if (tail) return { code: code + tail, map: null };
    },
  };
  return [studio, models];
}
