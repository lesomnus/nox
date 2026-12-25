import { realpathSync } from "node:fs";
import { relative, sep } from "node:path";
import type { Plugin, ViteDevServer } from "vite";
import { StudioClient } from "../src/client/client";
import { EditSession } from "../src/client/session";
import { useEditServer } from "./edit-server";
import { legacyEdit } from "./legacy-edit";
import { WorkingFiles } from "./preview";
import { PREFIX, proxyRequest, proxyUpgrade } from "./proxy";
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
};

/** Runs the edit server next to Vite and previews its working documents. */
export function noxStudio({
  workspace,
  screen,
  examples,
  stateDir,
}: StudioOptions): Plugin {
  let files: WorkingFiles | undefined;
  let screens: Screens | undefined;
  let close = async () => {};

  async function start(vite: ViteDevServer) {
    const { logger } = vite.config;
    const log = {
      info: (text: string) => logger.info(text, { timestamp: true }),
      error: (text: string) => logger.error(text, { timestamp: true }),
    };
    const root = realpathSync(workspace);
    const path = relative(root, realpathSync(screen)).split(sep).join("/");
    const { server, release } = await useEditServer({ root, stateDir, log });
    const client = new StudioClient({
      // The address changes when the server is started again.
      url: () => server.current?.url ?? "http://127.0.0.1:0",
      token: () => server.current?.token ?? "",
      label: "Vite",
    });
    close = async () => {
      files?.close();
      await client.close({ end: true });
      await release();
    };
    try {
      const edit = await EditSession.open(client, path);
      const list = examples && realpathSync(examples);
      screens = await Screens.open(client, root, path, list);
      files = new WorkingFiles(vite, client, root, screens.current);
      await files.update();
      return { server, edit, files, screens };
    } catch (e) {
      await close();
      throw e;
    }
  }

  return {
    name: "nox-studio",
    enforce: "pre",
    apply: "serve",
    resolveId(id) {
      if (id === "@screen") return files?.screenId;
      if (id === "@screen-source") return files?.screenId + "?raw";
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
      const { server, edit, files, screens } = await start(vite);
      vite.middlewares.use(PREFIX, (req, res) =>
        proxyRequest(req, res, server.current),
      );
      vite.httpServer?.on("upgrade", (req, socket, head) =>
        proxyUpgrade(req, socket, head, server.current),
      );
      vite.middlewares.use("/__nox/screen", (_, res) =>
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(
            JSON.stringify({
              path: screens.current.path,
              revision: files.revision,
            }),
          ),
      );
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
      vite.middlewares.use(
        "/__nox/edit",
        (req, res) => void files.batch(() => legacyEdit(req, res, edit)),
      );
    },
    closeBundle: () => close(),
  };
}
