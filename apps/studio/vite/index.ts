import { realpathSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import type { Plugin, ViteDevServer } from "vite";
import { AGENT_PREFIX, handleAgent } from "../agent/http";
import { AgentRunner } from "../agent/runner";
import { StudioClient } from "../src/client/client";
import type { ExecutionPolicy } from "../src/client/protocol";
import { EditSession } from "../src/client/session";
import { useEditServer } from "./edit-server";
import { legacyEdit } from "./legacy-edit";
import { WorkingFiles } from "./preview";
import { PREFIX, proxyRequest, proxyUpgrade } from "./proxy";

export type StudioOptions = {
  /** Only TSX files below this directory can be edited. */
  workspace: string;
  /** The screen to open. The browser never chooses it. */
  screen: string;
  /** Where the edit server keeps its journal. Default: `.nox-studio` in the workspace. */
  stateDir?: string;
  /** When code of an AI session may run before it is committed. Default: `ask`. */
  executionPolicy?: ExecutionPolicy;
};

/** Runs the edit server next to Vite and previews its working documents. */
export function noxStudio({
  workspace,
  screen,
  stateDir,
  executionPolicy,
}: StudioOptions): Plugin {
  let files: WorkingFiles | undefined;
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
      stateDir,
      executionPolicy,
      log,
    });
    const client = new StudioClient({
      // The address changes when the server is started again.
      url: () => server.current?.url ?? "http://127.0.0.1:0",
      token: () => server.current?.token ?? "",
      label: "Vite",
    });
    close = async () => {
      files?.close();
      await runner?.close();
      await client.close({ end: true });
      await release();
    };
    try {
      const edit = await EditSession.open(client, path);
      const document = edit.document;
      files = new WorkingFiles(vite, client, root, { document, path });
      await files.update();
      // Starts nothing before somebody chats.
      runner = new AgentRunner({
        server,
        stateDir: stateDir ? resolve(stateDir) : join(root, ".nox-studio"),
        log,
      });
      return { server, edit, files, path };
    } catch (e) {
      await close();
      throw e;
    }
  }

  return {
    name: "nox-studio",
    enforce: "pre",
    apply: "serve",
    load(id) {
      return files?.load(id);
    },
    hotUpdate({ file }) {
      // The edit server tells about these files, before and after they are written.
      if (files?.manages(file)) return [];
      files?.retry();
    },
    async configureServer(vite) {
      const { server, edit, files, path } = await start(vite);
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
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify({ path, revision: files.revision })),
      );
      vite.middlewares.use(
        "/__nox/edit",
        (req, res) => void files.batch(() => legacyEdit(req, res, edit)),
      );
    },
    closeBundle: () => close(),
  };
}
