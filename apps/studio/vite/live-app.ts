import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { Worker } from "node:worker_threads";
import type { ViteDevServer } from "vite";
import { noApp, writeCatalog, type AppInfo } from "./app";
import {
  aliasesOf,
  keepFound,
  readFound,
  slashes,
  type Request,
  type Scanned,
} from "./components";
import { formatFiles, isFormatFile, readFormats } from "./format";
import { aboutTailwind, tailwindOf } from "./tailwind-setting";
import { importsNox, usesNox } from "./uses-nox";
import { trace } from "./trace";
import type { Log } from "./edit-server";
import type { Checked, TypeProblem } from "./type-check";

export type AppOptions = {
  screen?: string;
  request: Request;
  /** The screens there are now. */
  screens: () => string[];
  /** For answers that take long to find, and the catalog of the edit server. */
  directory: string;
  nox?: Pick<AppInfo, "catalog" | "notices">;
  /** Whether to find out if the app uses Nox at all. */
  asksForNox?: boolean;
  /** Whether to write classes if the app has Tailwind. See `wantsTailwind`. */
  tailwind?: boolean;
};

const formatsOf = (
  { request: { root }, screen, screens }: AppOptions,
  opened: Iterable<string>,
) =>
  readFormats(root, [
    ...(screen ? [screen] : []),
    ...[...screens(), ...opened].map((file) => resolve(root, file)),
  ]);

/** The module that knows Tailwind is not even loaded for an app that does without. */
const themeOf = async (root: string) =>
  (await import("./tailwind")).readTheme(root);

/** Saves come in groups, and a search is not free. */
const QUIET_MS = 250;
/** The compiler looks for it in the directories around the app as well. */
const hasConfig = (directory: string): boolean =>
  existsSync(join(directory, "tsconfig.json")) ||
  (dirname(directory) !== directory && hasConfig(dirname(directory)));
const SETTINGS = /(^|\/)(tsconfig[^/]*|package)\.json$/;

/**
 * What Studio knows about the app, and goes on to learn. The types of a large app take many
 * seconds to read, so that happens in a thread of its own, and Studio starts without them or with
 * those of the last time.
 */
export class LiveApp {
  private worker: Worker | undefined;
  private requests = new Map<
    number,
    { resolve(answer: unknown): void; reject(error: Error): void }
  >();
  private count = 0;
  private files: string[] = [];
  private read: Record<string, string> = {};
  /** When the types were read last, by the clock of the files. */
  private since = 0;
  private waiting = new Set<() => void>();
  private watched = new Set<string>();
  /** Screens that somebody opened without the menu. */
  private opened = new Set<string>();
  private wanted = false;
  private moved = false;
  private running = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastTook = 0;
  private closed = false;
  /** What does not change while Studio is open. */
  private ownNotices: string[] = [];
  /** What is wrong with the settings of the formatter. */
  private formatNotices: string[] = [];
  private stop = () => {};
  private tell: (info: AppInfo) => Promise<void> = async () => {};
  private log: Log = { info: () => {}, error: () => {} };

  private constructor(
    private options: AppOptions,
    public info: AppInfo,
    /** Whether Studio writes classes of Tailwind. */
    readonly writesClasses: boolean,
  ) {}

  static async open(options: AppOptions) {
    const { request, directory, nox, screen } = options;
    const { root, viteAlias } = request;
    const started = Date.now();
    const [kept, version, { format, notices }, has] = await Promise.all([
      readFound(directory, request),
      tailwindOf(root),
      formatsOf(options, []),
      !options.asksForNox || usesNox(root),
    ]);
    const { tailwind, writes, notice, hint } = aboutTailwind(
      version,
      !!options.tailwind,
    );
    const own = [...(nox?.notices ?? []), ...(notice ? [notice] : [])];
    const info: AppInfo = {
      project: kept?.found.project ?? {
        components: [],
        aliases: aliasesOf(root, viteAlias),
      },
      screenProps: kept?.found.screenProps ?? {},
      catalog: nox?.catalog,
      tailwind,
      utilities: writes ? await themeOf(root) : undefined,
      hint,
      format,
      notices: [...own, ...(kept?.found.notices ?? []), ...notices],
      ...(!has && { withoutNox: true }),
      ...(!hasConfig(root) && { withoutConfig: true }),
      ...(!kept?.fresh && { reading: true }),
    };
    const app = new LiveApp(options, info, writes);
    app.ownNotices = own;
    app.files = kept?.files ?? [];
    app.read = kept?.read ?? {};
    if (kept?.fresh) app.since = started;
    app.formatNotices = notices;
    app.wanted = !kept?.fresh;
    await writeCatalog(app.info, directory, app.read);
    return app;
  }

  /** What the edit server reads at its start and with `catalog.reload`. */
  get catalog() {
    return join(this.options.directory, "catalog.json");
  }

  /** Follows the files. `tell` gets everything that is new, after the catalog was written. */
  follow(
    { watcher }: Pick<ViteDevServer, "watcher">,
    log: Log,
    tell: (info: AppInfo) => Promise<void>,
  ) {
    this.log = log;
    this.tell = tell;
    const heard = (event: string, given: string) => {
      const file = slashes(given);
      if (/\/node_modules\/(?!\.package-lock\.json$)/.test(file)) return;
      const added = event === "add" || event === "unlink";
      if (!added && event !== "change") return;
      if (isFormatFile(file) || (added && /\.[jt]sx$/.test(file)))
        void this.reformat();
      if (this.writesClasses && file.endsWith(".css")) void this.retheme();
      // What Studio serves of itself changes only while somebody works on it.
      if (relative(this.options.request.root, given).startsWith("..")) return;
      if (this.options.asksForNox) void this.lookForNox(event, given);
      if (added ? !/\.[cm]?[jt]sx?$/.test(file) : !this.watched.has(file))
        return;
      trace(
        "dev",
        `types: ${event} ${relative(this.options.request.root, given)}`,
      );
      this.moved ||= added || SETTINGS.test(file);
      this.ask();
    };
    watcher.on("all", heard);
    this.stop = () => void watcher.off("all", heard);
    const watch = () => {
      const { root } = this.options.request;
      const own = [
        "package.json",
        "tsconfig.json",
        "node_modules/.package-lock.json",
      ].map((name) => join(root, name));
      const files = [...own, ...formatFiles(root), ...this.files].map(slashes);
      const fresh = files.filter((file) => !this.watched.has(file));
      for (const file of fresh) this.watched.add(file);
      // A directory tells about new files as well, but the root may hold much else.
      const places = fresh.map((file) =>
        dirname(file) === slashes(root) || file.includes("/node_modules/")
          ? file
          : dirname(file),
      );
      if (places.length) watcher.add([...new Set(places)]);
    };
    this.watch = watch;
    watch();
    if (this.wanted) this.ask(0);
  }
  private watch = () => {};

  /** Reads what a screen imports that is not in the menu. */
  include(screen: string) {
    if (this.opened.has(screen) || this.options.screens().includes(screen))
      return;
    this.opened.add(screen);
    void this.reformat();
    this.ask(0);
  }

  async close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.stop();
    for (const done of [...this.waiting]) done();
    await this.worker?.terminate();
  }

  private ask(after = Math.min(5000, Math.max(QUIET_MS, this.lastTook))) {
    this.wanted = true;
    clearTimeout(this.timer);
    // Reading may take a while on a large app, so it does not follow every save on its heels.
    this.timer = setTimeout(() => void this.look(), after);
  }

  /** Reads the settings of the formatter again, which takes no thread. */
  private async reformat() {
    const { format, notices } = await formatsOf(this.options, this.opened);
    if (this.closed) return;
    const before = this.formatNotices;
    this.formatNotices = notices;
    const others = this.info.notices.filter((n) => !before.includes(n));
    await this.replace({
      ...this.info,
      format,
      notices: [...others, ...notices],
    }).catch((e: Error) => this.log.error(e.message));
  }

  /** The first file that imports Nox makes the app one that uses it, and the last one ends that. */
  private async lookForNox(event: string, file: string) {
    const { root } = this.options.request;
    const has =
      event !== "unlink" &&
      importsNox(await readFile(file, "utf8").catch(() => ""));
    if (has === !this.info.withoutNox) return;
    const next = has || (await usesNox(root));
    if (this.closed || next === !this.info.withoutNox) return;
    const { withoutNox: _, ...rest } = this.info;
    await this.replace({ ...rest, ...(!next && { withoutNox: true }) }).catch(
      (e: Error) => this.log.error(e.message),
    );
  }

  private async retheme() {
    const utilities = await themeOf(this.options.request.root);
    if (this.closed) return;
    await this.replace({ ...this.info, utilities }).catch((e: Error) =>
      this.log.error(e.message),
    );
  }

  /** With the screens that there are now. */
  private request(): Request {
    const { request, screens } = this.options;
    return {
      ...request,
      screens: [...new Set([...screens(), ...this.opened])],
    };
  }

  private async look() {
    if (this.running || this.closed || !this.wanted) return;
    this.running = true;
    trace("dev", "types: reads them");
    this.wanted = false;
    const { moved } = this;
    this.moved = false;
    const { request, directory } = this.options;
    const now = this.request();
    const started = Date.now();
    // The settings can change while this waits.
    const rest = () => {
      const { reading: _, withoutConfig: __, ...others } = this.info;
      return {
        ...others,
        ...(!hasConfig(request.root) && { withoutConfig: true }),
      };
    };
    let next: AppInfo;
    try {
      const scanned = await this.scan(now, moved);
      if (this.closed) return;
      const { project, screenProps, notices } = scanned.found;
      next = {
        ...rest(),
        project,
        screenProps,
        notices: [...this.ownNotices, ...notices, ...this.formatNotices],
      };
      this.files = scanned.files;
      this.read = scanned.read;
      this.since = started;
      this.watch();
      // A file may have changed meanwhile, and then the next answer is the one to keep.
      if (!this.wanted) await keepFound(directory, now, scanned);
    } catch (e) {
      if (this.closed) return;
      const problem = `Studio could not read the types of the app's components: ${(e as Error).message}`;
      const before = rest();
      next = {
        ...before,
        notices: [...new Set([...before.notices, problem])],
      };
    } finally {
      this.lastTook = Date.now() - started;
      this.running = false;
    }
    await this.replace(next).catch((e: Error) => this.log.error(e.message));
    if (this.wanted) return this.ask(this.waiting.size ? 0 : undefined);
    for (const done of [...this.waiting]) done();
  }

  /**
   * Waits until the types are those of the files as they are now, but not for longer than `limit`.
   * Tells whether there was anything to wait for. The watcher can hear of a change a moment late,
   * so the files themselves say when they changed.
   */
  async settled(limit: number) {
    const own = this.files.filter((f) => !/\/node_modules\//.test(slashes(f)));
    const changes = await Promise.all(
      own.map((f) =>
        stat(f).then(
          (s) => Math.max(s.mtimeMs, s.ctimeMs),
          () => 0,
        ),
      ),
    );
    if (this.closed) return false;
    const isNews = changes.some((at) => at >= this.since);
    if (!isNews && !this.wanted && !this.running) return false;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.waiting.delete(done);
        resolve();
      };
      const timer = setTimeout(done, limit);
      this.waiting.add(done);
      // What is being read already may have missed it.
      this.moved ||= isNews;
      if (isNews || this.wanted) this.ask(0);
    });
    return true;
  }

  private async replace(next: AppInfo) {
    const before = this.info;
    const same = JSON.stringify(next) === JSON.stringify(before);
    trace(
      "dev",
      `types: ${same ? "the same as before" : "news"}, ${this.lastTook} ms`,
    );
    if (same) return;
    this.info = next;
    for (const notice of next.notices)
      if (!before.notices.includes(notice)) this.log.info(notice);
    const { components } = next.project;
    if (before.reading && components.length)
      this.log.info(
        `Read the types of ${components.length} ${components.length === 1 ? "component" : "components"} in ${(this.lastTook / 1000).toFixed(1)} s.`,
      );
    await writeCatalog(next, this.options.directory, this.read);
    await this.tell(next);
    trace("dev", "types: told the pages");
  }

  private scan(request: Request, moved: boolean) {
    return this.send<Scanned>({ request, moved });
  }

  /** The errors of types that a draft has and its base had not. */
  check(files: Checked[]) {
    const request = this.request();
    return this.send<TypeProblem[] | undefined>({ request, files });
  }

  private send<T>(message: object) {
    const id = ++this.count;
    this.worker ??= this.start();
    this.worker.postMessage({ id, ...message });
    return new Promise<T>((resolve, reject) =>
      this.requests.set(id, {
        resolve: resolve as (answer: unknown) => void,
        reject,
      }),
    );
  }

  private start() {
    const worker = new Worker(new URL("./scan-worker.mjs", import.meta.url), {
      workerData: { root: resolve(this.options.request.root) },
    });
    worker.unref();
    worker.on("message", ({ id, scanned, error }) => {
      const request = this.requests.get(id);
      this.requests.delete(id);
      if (error === undefined) request?.resolve(scanned);
      else request?.reject(new Error(error));
    });
    const end = (error: Error) => {
      if (this.worker === worker) this.worker = undefined;
      for (const { reject } of this.requests.values()) reject(error);
      this.requests.clear();
    };
    worker.on("error", end);
    worker.on("exit", () => end(new Error("The thread ended.")));
    return worker;
  }
}
/** For the examples of this repository, which have no app around them. */
export const infoOf = (app: LiveApp | undefined) => app?.info ?? noApp;
