import { resolve } from "node:path";
import * as vite from "vite";
import {
  normalizePath,
  type EnvironmentModuleNode,
  type ViteDevServer,
} from "vite";
import type { WireModel } from "../../../tooling/catalog";
import type { StudioClient } from "../src/client/client";
import type { Diagnostic, Result } from "../src/client/protocol";
import { working } from "../src/client/state";
import { isSheet } from "../src/source/sheet-names";
import { VERSION_EVENT, type SentVersion } from "../src/client/version";
import type { Screen } from "./screens";

/** Vite 8 replaced esbuild. */
const { transformWithOxc: withOxc } = vite as unknown as {
  transformWithOxc?: (
    code: string,
    file: string,
    options: { jsx: { runtime: "automatic" } },
  ) => Promise<unknown>;
};
const compile = (code: string, file: string) =>
  withOxc
    ? withOxc(code, file, { jsx: { runtime: "automatic" } })
    : vite.transformWithEsbuild(code, file, { jsx: "automatic" });

type Version = {
  revision: string;
  code: string;
  /** Runs after the code. It can be long, so the other plugins do not get to see it. */
  tail?: string;
  shown?: SentVersion;
};
const VERSION_LIMIT = 200;
/** The name that the screen module gives its JSX runtime. */
export const JSX_SOURCE = "@nox-studio/screen";

/**
 * Serves open documents from the edit server's memory instead of from the disk. The screen also
 * gets the marks of the editor. A version that cannot be transformed is never sent to a browser.
 */
export class WorkingFiles {
  private root: string;
  /** The last good version of every managed file, by its Vite module ID. */
  private files = new Map<string, Version>();
  /** The version that is being tried, or that failed. */
  private tried = new Map<string, string>();
  /** Files whose latest version could not be transformed. */
  private failing = new Set<string>();
  /** Versions of the screen that browsers got, by revision. */
  private versions = new Map<string, SentVersion>();
  private running: Promise<void> | undefined;
  private again = false;
  /** A frame loads these anew, so it does not have to hear of them as well. */
  private opening = new Set<string>();
  private stop: () => void;
  private closed = false;

  constructor(
    private vite: ViteDevServer,
    private client: StudioClient,
    root: string,
    private screen: Screen,
  ) {
    this.root = root;
    this.stop = client.listen((message) => {
      if (message.type === "status" && message.status === "ready")
        // After a restart the server does not know the screen.
        void client
          .call("document.open", { path: this.screen.path })
          .then(() => this.update())
          .catch(() => {});
      void this.update();
    });
  }

  /** The module ID of a document. */
  idOf(path: string) {
    return normalizePath(resolve(this.root, path));
  }

  manages(id: string) {
    return this.files.has(id);
  }

  load(id: string) {
    return this.files.get(id)?.code;
  }

  /** What the transformed module ends with. */
  tail(id: string) {
    return this.files.get(id)?.tail;
  }

  /** The module ID of the screen. */
  get screenId() {
    return this.idOf(this.screen.path);
  }

  /** The version of the screen that browsers get. */
  get revision() {
    return this.files.get(this.screenId)?.revision;
  }

  /** The given version, or the latest one. */
  version(revision: string | null) {
    return this.versions.get(revision ?? this.revision ?? "");
  }

  private publish({ shown }: Version) {
    if (!shown) return;
    const { revision } = shown.model;
    this.versions.delete(revision);
    this.versions.set(revision, shown);
    if (this.versions.size > VERSION_LIMIT)
      this.versions.delete(this.versions.keys().next().value!);
    // Studio has it before a frame can show the version.
    this.vite.ws.send({ type: "custom", event: VERSION_EVENT, data: shown });
  }

  /** Marks another document as the screen. */
  async show(screen: Screen) {
    const before = this.screenId;
    this.screen = screen;
    this.versions.clear();
    const now = Date.now();
    this.opening = new Set([before, this.screenId]);
    for (const id of this.opening) {
      this.files.delete(id);
      this.tried.delete(id);
      this.failing.delete(id);
      // Only the open screen has marks. Whoever imports the file has to get the other form under
      // another address, because the frame may still have this one.
      for (const module of this.modules(id))
        this.vite.environments.client.moduleGraph.invalidateModule(
          module,
          new Set(),
          now,
          true,
        );
    }
    await this.update();
    this.opening.clear();
  }

  /** Waits until browsers have everything the server announced so far. */
  async update(): Promise<void> {
    this.again = true;
    if (this.closed) return;
    this.running ??= this.passes().then(() => {
      this.running = undefined;
      // Something may have come in after the last pass.
      if (this.again) return this.update();
    });
    return this.running;
  }

  private async passes() {
    while (this.again && !this.closed) {
      this.again = false;
      await this.pass();
    }
  }

  /** Asks for the screen again, whose layers mean more since the catalog changed. */
  async refresh() {
    this.versions.clear();
    this.tried.delete(this.screenId);
    await this.update();
  }

  /** Tries failed versions again, since another file changed that they may import. */
  retry() {
    if (!this.failing.size) return;
    for (const id of this.failing) this.tried.delete(id);
    void this.update();
  }

  close() {
    this.closed = true;
    this.stop();
  }

  private async pass() {
    const { state } = this.client;
    if (!state) return;
    const changed: string[] = [];
    for (const { id: document, path } of Object.values(state.documents)) {
      const id = this.idOf(path);
      const now = working(state, document);
      if (!now || this.tried.get(id) === now.revision) continue;
      const screen = document === this.screen.document;
      // Vite already has the content on disk of a file that is only read.
      if (!screen && !now.task && !this.files.has(id)) continue;
      try {
        if (await this.prepare(id, document, screen, now))
          if (!this.opening.has(id)) changed.push(id);
      } catch {
        // The file went away or the server did. An event follows.
      }
    }
    if (changed.length) this.send(changed);
  }

  /** Takes over a new version if it is good. Returns whether browsers need it. */
  private async prepare(
    id: string,
    document: string,
    screen: boolean,
    now: { revision: string; source: string },
  ) {
    let next: Version = { revision: now.revision, code: now.source };
    let problems: Diagnostic[] = [];
    if (screen) {
      const shown = await this.client.call("document.preview", { document });
      const { model, source } = shown;
      next = {
        revision: shown.revision,
        ...moduleOf(shown),
        shown: { model, source },
      };
      problems = shown.diagnostics;
    }
    this.tried.set(id, next.revision);
    const before = this.files.get(id);
    const same =
      before?.revision === next.revision && before.code === next.code;
    if (!problems.length && !same)
      problems = await this.problems(id, next, before);
    if (problems.length || this.failing.has(id))
      await this.report(document, next.revision, problems);
    if (!problems.length) {
      this.failing.delete(id);
      // The code can be the same and its layers still tell more.
      if (same) this.files.set(id, next);
      this.publish(next);
      // Browsers already have a version that came back.
      return !same;
    }
    this.failing.add(id);
    if (!before && screen) {
      const empty = this.placeholder(next);
      this.files.set(id, empty);
      this.publish(empty);
    }
    return false;
  }

  /** Transforms the module the way a browser's request would. */
  private async problems(
    id: string,
    next: Version,
    before: Version | undefined,
  ): Promise<Diagnostic[]> {
    const restore = () => {
      if (before) this.files.set(id, before);
      else this.files.delete(id);
      for (const module of this.modules(id)) this.invalidate(module);
    };
    this.files.set(id, next);
    try {
      const modules = this.modules(id);
      if (!modules.length && !isSheet(id)) await compile(next.code, id);
      for (const module of modules) {
        this.invalidate(module);
        await this.vite.environments.client.transformRequest(module.url);
      }
      return [];
    } catch (e) {
      restore();
      return describe(e);
    }
  }

  private modules(id: string): EnvironmentModuleNode[] {
    const { moduleGraph } = this.vite.environments.client;
    return [...(moduleGraph.getModulesByFile(id) ?? [])].filter(
      (module) => module.id === id,
    );
  }

  private invalidate(module: EnvironmentModuleNode) {
    this.vite.environments.client.moduleGraph.invalidateModule(module);
  }

  /** Nothing can be shown yet, but the editor should still open. */
  private placeholder({ revision }: Version): Version {
    const model: WireModel = {
      version: 2,
      revision,
      layers: [],
      file: this.screen.path,
    };
    const code = `export default function Screen() { return null }\n`;
    return {
      revision,
      code,
      tail: register(model, ""),
      shown: { model, source: "" },
    };
  }

  private async report(
    document: string,
    revision: string,
    diagnostics: Diagnostic[],
  ) {
    if (diagnostics.length) {
      const [{ message, line }] = diagnostics;
      this.vite.config.logger.error(
        `The preview keeps the last good version: ${message}${line ? ` (line ${line})` : ""}`,
        { timestamp: true },
      );
    }
    // A newer version makes the report pointless.
    await this.client
      .call("preview.report", {
        document,
        revision,
        stage: "transform",
        diagnostics,
      })
      .catch(() => {});
  }

  // Importers update as well: Vite walks up from each module until something accepts it.
  private send(ids: string[]) {
    const { client } = this.vite.environments;
    const modules = ids.flatMap((id) => this.modules(id));
    for (const module of modules) {
      const result = module.transformResult;
      void client.reloadModule(module);
      // `problems` has just transformed this version, which takes a while for a large screen. Files
      // that changed together may import each other's previous version, so those start over.
      if (modules.length > 1 || !result) continue;
      // Internal to Vite, which would transform again as long as it is set.
      Object.assign(module, { invalidationState: undefined });
      client.moduleGraph.updateModuleTransformResult(module, result);
    }
  }
}

/** Tells `followScreen` what ran, once all of the module did. */
const register = (model: WireModel, source: string) =>
  // Engines parse a string much faster than the same objects in code.
  `\n;globalThis.__noxScreen = { model: JSON.parse(${JSON.stringify(JSON.stringify(model))}), source: ${JSON.stringify(source)}, ` +
  `url: import.meta.url, count: (globalThis.__noxScreen?.count ?? 0) + 1 };\n`;

/**
 * The marked source with the model beside it. It is no export, because React only keeps the
 * state of a module that exports nothing but components.
 */
function moduleOf({ code, model, source }: Result<"document.preview">) {
  // On the first line, so that the others keep their numbers. The file's own choice wins.
  const runtime = code.includes("@jsxImportSource")
    ? ""
    : `/** @jsxImportSource ${JSX_SOURCE} */ `;
  return {
    code: runtime + code,
    tail: register(model, source),
  };
}

function describe(error: unknown): Diagnostic[] {
  const { message, errors, loc } = error as {
    message?: string;
    errors?: { text: string; location?: { line: number; column: number } }[];
    loc?: { line: number; column: number };
  };
  // Vite adds terminal colors.
  const plain = (text = "The module could not be transformed.") =>
    // eslint-disable-next-line no-control-regex
    text.replace(/\u001b\[\d+m/g, "").slice(0, 1000);
  if (errors?.length)
    return errors.slice(0, 20).map(({ text, location }) => ({
      message: plain(text),
      ...(location && { line: location.line, column: location.column + 1 }),
    }));
  return [
    {
      message: plain(message),
      ...(loc && { line: loc.line, column: loc.column + 1 }),
    },
  ];
}
