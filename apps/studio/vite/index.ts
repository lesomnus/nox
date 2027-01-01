import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import type { Parent } from "../src/client/place";
import { fileURLToPath } from "node:url";
import {
  normalizePath,
  type ErrorPayload,
  type Plugin,
  type ViteDevServer,
} from "vite";
import { AGENT_PREFIX, handleAgent } from "../agent/http";
import { AgentRunner } from "../agent/runner";
import { hearLastChange } from "./last-change";
import { StudioClient } from "../src/client/client";
import type { ExecutionPolicy } from "../src/client/protocol";
import { Boot, SERVER_HEADER } from "./boot";
import type { DraftClasses } from "./draft-classes";
import { useEditServer } from "./edit-server";
import { findImporter } from "./links";
import { infoOf, type LiveApp } from "./live-app";
import { REPORTS } from "./network";
import { separateOrigins } from "./origins";
import { handleReport } from "./blocked-reports";
import { ScreenNetwork } from "./screen-network";
import { BLOCKED_EVENT } from "../src/client/network";
import { APP_EVENT } from "../src/client/version";
import { IMPORT_EVENT } from "../src/frame/protocol";
import { JSX_SOURCE, WorkingFiles } from "./preview";
import { PreviewStates } from "./preview-states";
import { PAGE, Prebuilt } from "./prebuilt";
import { isOwnPage, PREFIX, proxyRequest, proxyUpgrade } from "./proxy";
import { trace } from "./trace";
import { isolationOf } from "./isolation";
import type { StudioConfig } from "../package/index.mjs";
import { DENIED, expectReadable } from "./reading";
import {
  filesOf,
  hasTraces,
  loadedBy,
  loaderCode,
  ownCode,
  ownModule,
  plainSheets,
  stylesOf,
  versionsOfStyles,
  urlOf,
} from "./screen-module";
import { classesOfSheet } from "../src/source/sheet-names";
import { AppRoutes, filesOfApp, handleRoutes, routesOf } from "./routes";
import { handleFormat, Screens } from "./screens";
import { followChecks } from "./type-check";
import { handleStyleUses, indexOf } from "./style-uses";
import { handleComponents } from "./component-home";
import type { AppSetup } from "./app-setup";

export type StudioOptions = {
  /** Only TSX and CSS files below this directory can be edited. */
  workspace: string;
  /** The screen to start with. Default: the first file with a component. */
  screen?: string;
  /** Patterns for the screens to offer in addition, from the workspace. */
  screens?: readonly string[];
  /** The module that default-exports a `StudioSetup`, if there is one. */
  setup?: AppSetup;
  /** What is known about the app that the workspace belongs to. */
  app?: LiveApp;
  /** Where the edit server keeps its journal. Default: `.nox-studio` in the workspace. */
  stateDir?: string;
  /** When code of an AI session may run before it is committed. Default: `ask`. */
  executionPolicy?: ExecutionPolicy;
  /** Where the code of the screens may go. Default: only to this server. */
  network?: ScreenNetwork;
  /** Default: as the headers of the server say. */
  isolation?: StudioConfig["crossOriginIsolation"];
  /** What the screens may use of the machine. */
  devices?: StudioConfig["devices"];
  /** The screens are those of this repository, and import the Nox of this repository. */
  ownNox?: boolean;
};

const noSetup = fileURLToPath(
  new URL("../src/client/no-setup.ts", import.meta.url),
);

/** What the frame takes from Nox, besides the components that a screen imports. */
const frameWith = (name: "own" | "app" | "none") =>
  normalizePath(
    fileURLToPath(new URL(`../src/frame/nox-${name}.ts`, import.meta.url)),
  );

/** Editing these would change Studio under the hands of whoever does it. */
const own = ["agent", "server", "src", "tests", "vite"].map((name) =>
  fileURLToPath(new URL("../" + name, import.meta.url)),
);
/**
 * The name of a class of a CSS Module. Vite's own names change with every edit of the file. The
 * sheet then applies before React draws the screen with the new names, and in between nothing on
 * the screen has the styles of its classes.
 */
const classNameIn = (name: string, file: string) =>
  `_${name}_${createHash("sha256").update(file).digest("hex").slice(0, 8)}`;
/** The state directory, also by the name that it has behind a link. */
const stateOf = (directory: string) => {
  const names = [resolve(directory)];
  if (existsSync(directory)) names.push(realpathSync(directory));
  return names.flatMap((name) => [
    normalizePath(name),
    normalizePath(name) + "/**",
  ]);
};

/**
 * Vite puts an error in front of every page that it serves. That a module has a wrong import is
 * only for the frame that asked for it, because Studio says so next to the canvas, where one can
 * go on.
 */
function quietImports(
  { environments }: ViteDevServer,
  refused: (id: string) => void,
) {
  const { hot } = environments.client;
  const send = hot.send.bind(hot) as (...args: unknown[]) => void;
  hot.send = (...args: unknown[]) => {
    const [said] = args as [Partial<ErrorPayload> | string];
    const isImport =
      typeof said === "object" &&
      said.type === "error" &&
      said.err?.plugin === "vite:import-analysis";
    if (!isImport) return send(...args);
    if (said.err?.id) refused(said.err.id);
    send({ type: "custom", event: IMPORT_EVENT, data: { err: said.err } });
  };
}

/** An insert does not wait longer for the types of the app. */
const SETTLE_MS = 5000;

/** Runs the edit server next to Vite and previews its working documents. */
export function noxStudio({
  workspace,
  screen,
  screens: patterns = [],
  setup,
  stateDir,
  app,
  executionPolicy,
  network = new ScreenNetwork(workspace, undefined, {}, {}),
  isolation,
  devices,
  ownNox,
}: StudioOptions): Plugin[] {
  let files: WorkingFiles | undefined;
  let screens: Screens | undefined;
  let runner: AgentRunner | undefined;
  let prebuilt: Prebuilt | undefined;
  const boot = new Boot();
  let close = async () => {};
  /** What pages know. The layers of the screens are those that follow from it. */
  const told = () => ({
    ...infoOf(app),
    ...network.about(),
    devices,
    ...(setup?.now && { setup: setup.now }),
  });
  const setupId = () => normalizePath(setup?.now ?? noSetup);
  const noxId = () =>
    frameWith(ownNox ? "own" : infoOf(app).withoutNox ? "none" : "app");
  /** A frame that loads from now on resolves the two above again. */
  const forgetFrame = (vite: ViteDevServer) => {
    const { moduleGraph } = vite.environments.client;
    const modules =
      prebuilt && moduleGraph.getModulesByFile(prebuilt.ofFrame("main.tsx"));
    for (const module of modules ?? []) moduleGraph.invalidateModule(module);
  };
  /** What Vite serves files from. */
  let root = "";

  async function start(vite: ViteDevServer) {
    const { logger } = vite.config;
    const log = {
      info: (text: string) => logger.info(text, { timestamp: true }),
      error: (text: string) => logger.error(text, { timestamp: true }),
    };
    const root = realpathSync(workspace);
    // A file that is gone gets its answer from the edit server, like any other that does not open.
    const place =
      screen && (existsSync(screen) ? realpathSync(screen) : resolve(screen));
    const path = place && relative(root, place).split(sep).join("/");
    const { server, release } = await useEditServer({
      root,
      own,
      stateDir,
      executionPolicy,
      catalog: app?.catalog,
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
      setup?.close();
      await network.close();
      await app?.close();
      files?.close();
      await runner?.close();
      await client.close({ end: true });
      await release();
    };
    try {
      await client.connect();
      trace("dev", "start: the edit server answers");
      files = new WorkingFiles(vite, client, root, classes);
      screens = await Screens.open(client, files, root, path, patterns);
      trace("dev", `start: the first screen is ${screens.latest ?? "missing"}`);
      // Starts nothing before somebody chats.
      runner = new AgentRunner({
        server,
        stateDir: stateDir ? resolve(stateDir) : join(root, ".nox-studio"),
        log,
      });
      void runner.announce(log).catch((e) => log.error(String(e)));
      const shown = files;
      followChecks(client, root, app && ((drafts) => app.check(drafts)));
      if (screens.latest) app?.include(screens.latest);
      app?.follow(vite, log, async () => {
        await client.call("catalog.reload", {});
        await shown.refresh();
        forgetFrame(vite);
        // Last, because a page asks for the version on the canvas again.
        vite.ws.send({ type: "custom", event: APP_EVENT, data: told() });
      });
      const tell = () =>
        vite.ws.send({ type: "custom", event: APP_EVENT, data: told() });
      setup?.follow(() => {
        forgetFrame(vite);
        tell();
      });
      network.follow(log, tell);
      return { server, files, screens };
    } catch (e) {
      await close();
      throw e;
    }
  }

  /** Set before Vite serves the first style sheet. */
  let classes: DraftClasses | undefined;

  const studio: Plugin = {
    name: "nox-studio",
    enforce: "pre",
    apply: "serve",
    config: ({ css }) => ({
      // An app that names its classes itself keeps its names.
      ...(css?.modules !== false &&
        !css?.modules?.generateScopedName && {
          css: { modules: { generateScopedName: classNameIn } },
        }),
      server: {
        fs: {
          strict: true,
          deny: [...DENIED, ...(stateDir ? stateOf(stateDir) : [])],
        },
      },
    }),
    resolveId(id, importer) {
      // Replaces React's in the screen module. See `WorkingFiles`.
      if (id === `${JSX_SOURCE}/jsx-dev-runtime`)
        return prebuilt?.ofFrame("jsx-dev-runtime.ts");
      const built =
        prebuilt?.resolve(id) ?? prebuilt?.inFrame(id, importer, root);
      if (built) return built;
      if (id === "@screen")
        return screens?.latest && files?.screenIdOf(screens.latest);
      if (loadedBy(id) !== undefined) return id;
      const open = files?.resolve(id);
      if (open) return open;
      if (id === "@studio-setup") return setupId();
      if (id === "@studio-nox") return noxId();
    },
    transformIndexHtml: {
      order: "pre",
      handler(html, { path }) {
        const alive = boot.begin(html, path);
        if (!prebuilt) return alive;
        return path === "/index.html"
          ? prebuilt.withoutSources(alive)
          : alive.replace("/src/frame/start.ts", () =>
              urlOf(root, prebuilt!.ofFrame("start.ts")),
            );
      },
    },
    async load(id) {
      const path = loadedBy(id);
      const part = await ownCode(id);
      if (part !== undefined) return part;
      if (path === undefined) expectReadable(this.environment.config, id);
      if (path !== undefined) return loaderCode(root, path, files!.idOf(path));
      await files?.openModule(id);
      return files?.load(id);
    },
    transform: {
      // Before Tailwind, wherever the app has it among its plugins.
      order: "pre",
      handler(code, id) {
        const fed = classes?.addTo(code, id);
        if (fed) return { code: fed, map: null };
      },
    },
    hotUpdate({ type, file, modules }) {
      // The style sheets were sent when it was written.
      if (file === classes?.file) return [];
      // The edit server tells about these files, before and after they are written. Tailwind reads
      // them itself and writes its style sheet anew, which depends on them.
      if (files?.manages(file))
        return modules
          .flatMap((module) => [...module.importers])
          .filter(({ id }) => id && /\.css(\?|$)/.test(id));
      files?.retry();
      // Nobody can load it any more. Whatever still imports it has to say so.
      if (type === "delete")
        return modules.flatMap((module) => [...module.importers]);
    },
    async configureServer(vite) {
      root = vite.config.root;
      quietImports(vite, (id) => files?.refused(id));
      if (app?.writesClasses) {
        const { DraftClasses } = await import("./draft-classes");
        classes = await DraftClasses.open(
          realpathSync(workspace),
          resolve(stateDir ?? join(workspace, ".nox-studio")),
        );
      }
      const { logger } = vite.config;
      const [{ server, files, screens }, parts] = await Promise.all([
        start(vite),
        Prebuilt.open(
          {
            info: (text) => logger.info(text, { timestamp: true }),
            error: (text) => logger.error(text, { timestamp: true }),
          },
          ownNox,
        ),
      ]);
      prebuilt = parts;
      trace("dev", "start: ready");
      hearLastChange(vite);
      if (parts.sources.length) {
        vite.watcher.add(parts.sources);
        vite.watcher.on("all", (_, file) => {
          if (!parts.outdated(normalizePath(file))) return;
          vite.moduleGraph.invalidateAll();
          vite.ws.send({ type: "full-reload" });
        });
      }
      vite.middlewares.use((_, res, next) => {
        res.setHeader(SERVER_HEADER, boot.id);
        next();
      });
      vite.middlewares.use(
        PAGE.slice(0, -1),
        (req, res) => void parts.serve(req, res),
      );
      vite.middlewares.use(
        (req, res, next) =>
          void separateOrigins(
            vite,
            screens.latest ?? "",
            network.now,
            isolationOf(isolation, vite.config.server.headers),
            req,
            res,
            next,
          ),
      );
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
      // The layers and the text of a version that a frame shows. Studio does not take the frame's
      // word for them.
      vite.middlewares.use("/__nox/screen/version", (req, res) => {
        const { searchParams } = new URL(req.url ?? "", "http://localhost");
        // It can be one that was forgotten. That is no error, and a browser would write one into the
        // console.
        const version = files.version(
          searchParams.get("path") ?? screens.latest ?? "",
          searchParams.get("revision"),
        );
        res
          .writeHead(200, {
            "content-type": "application/json",
            "cache-control": "no-store",
          })
          .end(JSON.stringify(version ?? null));
      });
      // For pictures of a screen with the draft of a task. See `DraftNow` in the page.
      vite.middlewares.use("/__nox/screen/draft", async (req, res) => {
        const { searchParams } = new URL(req.url ?? "", "http://localhost");
        const about = await files
          .draftOn(
            searchParams.get("path") ?? screens.latest ?? "",
            searchParams.get("task") ?? "",
            Number(searchParams.get("seq")),
          )
          .catch(() => undefined);
        if (!about) return void res.writeHead(500).end();
        const scanned = !app?.info.tailwind || !!classes?.isRead;
        res
          .writeHead(200, {
            "content-type": "application/json",
            "cache-control": "no-store",
          })
          .end(JSON.stringify({ ...about, scanned }));
      });
      // Where something is imported that its module does not export.
      vite.middlewares.use("/__nox/screen/importer", async (req, res) => {
        const { searchParams } = new URL(req.url ?? "", "http://localhost");
        const found = await findImporter(
          vite,
          realpathSync(workspace),
          (id) => files.load(id),
          searchParams.get("module") ?? "",
          searchParams.get("name") ?? "",
        ).catch(() => undefined);
        res
          .writeHead(200, {
            "content-type": "application/json",
            "cache-control": "no-store",
          })
          .end(JSON.stringify(found ?? null));
      });
      const routes = new AppRoutes(
        async () =>
          routesOf(
            resolve(workspace),
            infoOf(app).project,
            (await screens.offered()).filter((path) => !setup?.is(path)),
            setup?.now &&
              relative(resolve(workspace), setup.now).split(sep).join("/"),
          ),
        (routes) => filesOfApp(resolve(workspace), infoOf(app).project, routes),
      );
      /** Where Vite has what the app puts around a screen. */
      const parentsOf = async (path: string) =>
        (await routes.now().catch(() => []))
          .filter((r) => r.file === path)
          .flatMap((r) => r.parents ?? [])
          .map((p) => moduleOfParent(p));
      const moduleOfParent = ({ file, name, own }: Parent) => {
        const id = files.idOf(file);
        return own ? ownModule(id, name) : id;
      };
      vite.watcher.on("all", (_, file) => routes.changed(file));
      const states = new PreviewStates(
        resolve(stateDir ?? join(workspace, ".nox-studio")),
      );
      vite.middlewares.use(
        "/__nox/preview-states",
        (req, res) => void states.handle(req, res),
      );
      // Before the one below, which would answer it as well.
      vite.middlewares.use("/__nox/app/settled", async (_, res) => {
        const waited = await app?.settled(SETTLE_MS).catch(() => false);
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify({ waited: !!waited }));
      });
      vite.middlewares.use("/__nox/app", (_, res) =>
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify(told())),
      );
      vite.middlewares.use(
        "/__nox/network",
        (req, res) => void network.handle(req, res, server.current),
      );
      vite.middlewares.use(
        REPORTS,
        (req, res) =>
          void handleReport(req, res, (data) =>
            vite.ws.send({ type: "custom", event: BLOCKED_EVENT, data }),
          ),
      );
      // What the entry of the app has and this screen lacks.
      vite.middlewares.use("/__nox/screen/around", async (req, res) => {
        const { searchParams } = new URL(req.url ?? "", "http://localhost");
        const id = files.screenIdOf(
          searchParams.get("path") ?? screens.latest ?? "",
        );
        const missing = await setup
          ?.missing(vite, filesOf(vite, id))
          .catch(() => undefined);
        res
          .writeHead(200, {
            "content-type": "application/json",
            "cache-control": "no-store",
          })
          .end(JSON.stringify(missing ?? null));
      });
      if (setup)
        vite.middlewares.use(
          "/__nox/setup",
          (req, res) => void setup.handle(req, res, server.current),
        );
      vite.middlewares.use("/__nox/screen", async (req, res) => {
        const { searchParams } = new URL(req.url ?? "", "http://localhost");
        // The places in the app of the screen that a frame is about to open.
        const placed = searchParams.get("routes");
        if (placed !== null) {
          const all = await routes.now().catch(() => []);
          const own = all
            .filter((r) => r.file === placed && !r.guessed)
            .map((r) => ({
              ...r,
              parents: r.parents?.map((parent) => ({
                ...parent,
                url:
                  urlOf(root, files.idOf(parent.file)) +
                  (parent.own ? ownModule("", parent.name) : ""),
              })),
            }));
          return void res
            .writeHead(200, { "content-type": "application/json" })
            .end(JSON.stringify(own));
        }
        // Whether the app has a screen in the same document as its pages.
        const own = searchParams.get("app");
        if (own !== null) {
          const has = await routes.has(own);
          return void res
            .writeHead(200, { "content-type": "application/json" })
            .end(JSON.stringify(has));
        }
        const left = searchParams.get("left");
        const path = searchParams.get("path") ?? left ?? screens.latest ?? "";
        const frame = parts.ofFrame("start.ts");
        const ids = [
          frame,
          setupId(),
          ...(await parentsOf(path)),
          files.screenIdOf(path),
        ];
        let sums: Awaited<ReturnType<typeof versionsOfStyles>> | undefined;
        try {
          if (searchParams.has("sums"))
            sums = await versionsOfStyles(vite, ids);
        } catch {
          // Vite is about to start again or to end, and nobody else would hear of it.
          return void res.writeHead(503).end();
        }
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            path,
            revision: files.revisionOf(path),
            styles: stylesOf(vite, ids),
            // For a frame that makes sure that it has the latest ones.
            ...(sums && { sums }),
            // For a frame that is about to leave a screen.
            ...(left !== null && {
              traces: await hasTraces(
                vite,
                files.screenIdOf(left),
                [frame, setupId()],
                (id) => files.load(id),
              ).catch(() => true),
            }),
          }),
        );
      });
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
        "/__nox/style-uses",
        (req, res) =>
          void handleStyleUses(
            req.url,
            res,
            resolve(workspace),
            infoOf(app).project,
          ),
      );
      // The files of plain CSS that a screen uses, with the classes that they have rules for.
      vite.middlewares.use("/__nox/style-sheets", async (req, res) => {
        const { searchParams } = new URL(req.url ?? "", "http://localhost");
        const base = realpathSync(workspace);
        const path = searchParams.get("path") ?? screens.latest ?? "";
        const found = await Promise.all(
          plainSheets(vite, base, [setupId(), files.screenIdOf(path)]).map(
            async (path) => ({
              path,
              // It can be gone by now.
              classes: classesOfSheet(
                await readFile(join(base, path), "utf8").catch(() => ""),
              ),
            }),
          ),
        );
        res
          .writeHead(200, {
            "content-type": "application/json",
            "cache-control": "no-store",
          })
          .end(JSON.stringify(found));
        // Somebody who selects one of their rules asks next who else has it.
        const index = indexOf(resolve(workspace));
        for (const { path, classes } of found)
          if (classes.length) await index.names(path, classes).catch(() => {});
      });
      vite.middlewares.use(
        "/__nox/component",
        (req, res) =>
          void handleComponents(
            req.url,
            res,
            resolve(workspace),
            infoOf(app).project,
            (path) => screens.isScreen(path),
          ).catch(() => res.writeHead(500).end()),
      );
      vite.middlewares.use(
        "/__nox/format",
        (req, res) => void handleFormat(req, res, resolve(workspace)),
      );
      // The addresses of the app, for links and for what a preview opens.
      vite.middlewares.use(
        "/__nox/routes",
        (_, res) =>
          void handleRoutes(res, routes).catch(() => res.writeHead(500).end()),
      );
      vite.middlewares.use("/__nox/screens", (req, res) =>
        screens.handle(req, res).then(() => {
          if (screens.latest) app?.include(screens.latest);
        }),
      );
    },
    closeBundle: () => close(),
  };
  const models: Plugin = {
    name: "nox-studio-model",
    enforce: "post",
    apply: "serve",
    // Vite looks for the modules of a page before this.
    transformIndexHtml: {
      order: "post",
      handler: (html) => boot.end(prebuilt?.withPage(html) ?? html),
    },
    transform(code, id) {
      const tail = files?.tail(id);
      if (tail) return { code: code + tail, map: null };
    },
  };
  return [studio, models];
}
