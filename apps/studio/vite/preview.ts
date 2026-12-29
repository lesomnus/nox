import { relative, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  normalizePath,
  type EnvironmentModuleNode,
  type ViteDevServer,
} from "vite";
import type { WireModel } from "../../../tooling/catalog";
import type { StudioClient } from "../src/client/client";
import type { Diagnostic, Result } from "../src/client/protocol";
import { isActive, working } from "../src/client/state";
import { isSheet } from "../src/source/sheet-names";
import { LAYERS_EVENT, VERSION_EVENT } from "../src/client/fresh";
import type { SentVersion } from "../src/client/version";
import { compile } from "./compile";
import { trace } from "./trace";
import { newWords } from "./class-words";
import type { DraftClasses } from "./draft-classes";
import { filesOf, MARKED, SAVED } from "./screen-module";

type Version = {
  revision: string;
  code: string;
  /** Runs after the code. It can be long, so the other plugins do not get to see it. */
  tail?: string;
  shown?: SentVersion;
  /** It draws nothing, because no version of the screen could be loaded so far. */
  empty?: true;
};
const VERSION_LIMIT = 200;
/** The name that the screen module gives its JSX runtime. */
export const JSX_SOURCE = "@nox-studio/screen";

/**
 * Serves open documents from the edit server's memory instead of from the disk. Those that a window
 * shows as its screen are also there with the marks of the editor. A version that cannot be transformed is never sent to a browser.
 */
export class WorkingFiles {
  private root: string;
  /** The last good version of every managed file, by its Vite module ID. */
  private files = new Map<string, Version>();
  /** The saved version of every screen as it was served last, also below a draft. */
  private saved = new Map<string, Version>();
  /** The version that is being tried, or that failed. */
  private tried = new Map<string, string>();
  /** Files whose latest version could not be transformed. */
  private failing = new Set<string>();
  /** The paths of the documents that are screens. */
  private screens = new Map<string, string>();
  /** Versions of the screens that browsers got, by path and revision. */
  private versions = new Map<string, SentVersion>();
  /** Screens whose layers are others in the same version. */
  private turned = new Set<string>();
  private running: Promise<void> | undefined;
  private again = false;
  private stop: () => void;
  private closed = false;

  constructor(
    private vite: ViteDevServer,
    private client: StudioClient,
    root: string,
    /** Only if Studio writes classes of Tailwind. */
    private classes?: DraftClasses,
  ) {
    this.root = root;
    this.stop = client.listen((message) => {
      if (message.type === "status" && message.status === "ready")
        // After a restart the server does not know the screens.
        for (const path of this.screens.values())
          void client
            .call("document.open", { path })
            .then(() => this.update())
            .catch(() => {});
      // The layers of the other screens can take more or less now, in the same version.
      if (message.type === "event" && message.event === "components.changed")
        for (const [document, path] of this.screens)
          if (document !== message.data.document)
            this.tried.delete(this.screenIdOf(path));
      void this.update();
    });
  }

  /** The module ID of a document. */
  idOf(path: string) {
    return normalizePath(resolve(this.root, path));
  }

  /** The module ID of a document as a screen. */
  screenIdOf(path: string) {
    return this.idOf(path) + MARKED;
  }

  /** Whether browsers get another version of a file than the one on the disk. */
  manages(file: string) {
    return this.files.has(file) || this.files.has(file + MARKED);
  }

  /** The module ID of an open screen, which outlives its file, for an address or an ID of it. */
  resolve(id: string) {
    const known = [id, normalizePath(this.root) + id];
    if (id.includes(SAVED)) return known.find((name) => this.savedAt(name));
    if (!id.endsWith(MARKED)) return undefined;
    return known.find((name) => this.files.has(name));
  }

  load(id: string) {
    return (this.files.get(id) ?? this.savedAt(id) ?? this.draftOf(id))?.code;
  }

  /** The saved version that a module ID ends with. */
  private savedAt(id: string) {
    const at = id.indexOf(SAVED);
    if (at < 0) return;
    const version = this.saved.get(id.slice(0, at) + MARKED);
    return version?.revision === id.slice(at + SAVED.length)
      ? version
      : undefined;
  }

  /** The draft of a screen for another one that imports it. Nobody had asked for it before. */
  private draftOf(id: string): Version | undefined {
    const { state } = this.client;
    const [document] =
      [...this.screens].find(([, path]) => this.idOf(path) === id) ?? [];
    const now = document && state && working(state, document);
    const marked = this.files.get(id + MARKED);
    if (!now || !now.task || marked?.revision !== now.revision) return;
    const version = { revision: now.revision, code: now.source };
    this.files.set(id, version);
    this.tried.set(id, now.revision);
    return version;
  }

  /** What the transformed module ends with. */
  tail(id: string) {
    return (this.files.get(id) ?? this.savedAt(id))?.tail;
  }

  /** The version of a screen that browsers get. */
  revisionOf(path: string) {
    return this.files.get(this.screenIdOf(path))?.revision;
  }

  /** The given version of a screen, or the latest one. */
  version(path: string, revision: string | null) {
    return this.versions.get(
      keyOf(path, revision ?? this.revisionOf(path) ?? ""),
    );
  }

  /** Serves a file as a screen from now on. Returns its path in the workspace. */
  async open(path: string) {
    const { document, seq } = await this.client.call("document.open", { path });
    this.screens.set(document.id, document.path);
    // It can be there with the layers from before another file changed.
    await this.client.reached(seq);
    await this.update();
    return document.path;
  }

  /** Does that for a module that a browser asks for, such as after the dev server was restarted. */
  async openModule(id: string) {
    if (!id.endsWith(MARKED) || this.files.has(id)) return;
    const file = id.slice(0, -MARKED.length);
    await this.open(relative(this.root, file));
  }

  /**
   * A browser asked for a module and could not get it. Before that, only its syntax was looked at,
   * so this version is none that worked.
   */
  refused(id: string) {
    const version = this.files.get(id);
    if (version) version.empty = true;
  }

  private publish({ shown }: Version) {
    if (!shown) return;
    const key = keyOf(shown.model.file, shown.model.revision);
    const before = this.versions.get(key);
    if (before && !isDeepStrictEqual(before.model.layers, shown.model.layers))
      this.turned.add(shown.model.file);
    this.versions.delete(key);
    this.versions.set(key, shown);
    if (this.versions.size > VERSION_LIMIT)
      this.versions.delete(this.versions.keys().next().value!);
    trace("dev", `screen: ${key} is sent, ${shown.model.layers.length} layers`);
    // Studio has it before a frame can show the version.
    this.vite.ws.send({ type: "custom", event: VERSION_EVENT, data: shown });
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

  /** Asks for the screens again, whose layers mean more since the catalog changed. */
  async refresh() {
    // An answer from before that is still on its way would count as the new one.
    while (this.running) await this.running;
    this.versions.clear();
    for (const path of this.screens.values())
      this.tried.delete(this.screenIdOf(path));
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

  /**
   * Everything that a task has as a draft: the file, its content on the disk, and what browsers
   * should have of it, which is less than the draft if that may not run yet.
   */
  private drafts(id?: string) {
    const { state } = this.client;
    if (!state) return [];
    return state.tasks
      .filter((t) => isActive(t) && (!id || t.id === id))
      .flatMap((task) =>
        task.drafts.flatMap(({ document, preview }) => {
          const { path, source } = state.documents[document] ?? {};
          const now = working(state, document);
          if (path === undefined || source === undefined || !now) return [];
          return [{ path, before: source, ...now, withheld: !!preview }];
        }),
      );
  }

  /**
   * What a picture of a screen has to know about the draft of a task. Browsers were sent everything
   * up to the event `seq` before this answers.
   */
  async draftOn(path: string, task: string, seq: number) {
    await this.client.reached(seq);
    await this.update();
    const files = filesOf(this.vite, this.screenIdOf(path));
    const mine = this.drafts(task).filter((d) => files.has(this.idOf(d.path)));
    const outdated = mine.filter((draft) => {
      const id =
        draft.path === path ? this.screenIdOf(path) : this.idOf(draft.path);
      const known = this.files.get(id)?.revision;
      return draft.withheld || known !== draft.revision;
    });
    return {
      outdated: outdated.map((d) => d.path),
      classes: [
        ...new Set(mine.flatMap((d) => newWords(d.before, d.source))),
      ].slice(0, 2000),
    };
  }

  /** Before the modules, so that no page shows a class without its CSS for longer than it must. */
  private async styleDrafts() {
    const drafts = this.drafts().map((d) => ({
      before: d.before,
      now: d.source,
    }));
    const { client } = this.vite.environments;
    // Without them the page has no CSS for a new class, which is no reason to keep the draft back.
    const sheets = await this.classes?.take(drafts).catch(() => []);
    for (const id of sheets ?? []) {
      const sheet = client.moduleGraph.getModuleById(id);
      if (sheet) void client.reloadModule(sheet);
    }
  }

  private async pass() {
    const { state } = this.client;
    if (!state) return;
    await this.styleDrafts();
    const changed: string[] = [];
    for (const { id: document, path } of Object.values(state.documents)) {
      const now = working(state, document);
      if (!now) continue;
      const screen = this.screens.has(document);
      const id = this.idOf(path);
      const forms = screen ? [this.screenIdOf(path)] : [];
      // Vite already has the content on disk of a file that is only read. It does not hear of the
      // changes of a screen, which another one can import.
      if (
        this.files.has(id) ||
        (screen ? this.modules(id).length > 0 : now.task)
      )
        forms.push(id);
      for (const form of forms) {
        if (this.tried.get(form) === now.revision) continue;
        try {
          if (await this.prepare(form, document, path, now)) changed.push(form);
        } catch {
          // The file went away or the server did. An event follows.
        }
      }
    }
    if (changed.length) this.send(changed);
    for (const path of this.turned)
      this.vite.ws.send({ type: "custom", event: LAYERS_EVENT, data: path });
    this.turned.clear();
  }

  /** Takes over a new version if it is good. Returns whether browsers need it. */
  private async prepare(
    id: string,
    document: string,
    path: string,
    now: { revision: string; source: string },
  ) {
    const screen = id.endsWith(MARKED);
    let next: Version = { revision: now.revision, code: now.source };
    let problems: Diagnostic[] = [];
    let isSaved = false;
    if (screen) {
      const shown = await this.client.call("document.preview", { document });
      const { model, source } = shown;
      next = {
        revision: shown.revision,
        ...moduleOf(shown),
        shown: { model, source },
      };
      problems = shown.diagnostics;
      isSaved = shown.revision === shown.savedRevision;
    }
    this.tried.set(id, next.revision);
    const before = this.files.get(id);
    const same =
      before?.revision === next.revision && before.code === next.code;
    if (!problems.length && !same)
      problems = await this.problems(id, next, before);
    // The screen itself tells about its problems.
    const tells = screen || !this.screens.has(document);
    if (tells && (problems.length || this.failing.has(id)))
      await this.report(document, next.revision, problems);
    if (!problems.length) {
      this.failing.delete(id);
      if (isSaved) this.saved.set(id, next);
      // The code can be the same and its layers still tell more.
      if (same) this.files.set(id, next);
      this.publish(next);
      // Browsers already have a version that came back.
      return !same;
    }
    trace(
      "dev",
      `screen: ${path} ${next.revision.slice(0, 8)} fails: ${problems[0].message}`,
    );
    this.failing.add(id);
    if (!screen || (before && !before.empty)) return false;
    // There is no version that worked, so whoever edits the file goes on with it as it is.
    const empty = this.placeholder(path, next);
    this.files.set(id, empty);
    this.publish(empty);
    return !!before;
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
      if (!modules.length && !isSheet(id))
        await compile(next.code, id.replace(MARKED, ""));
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
    return [
      ...(moduleGraph.getModulesByFile(id.replace(MARKED, "")) ?? []),
    ].filter((module) => module.id === id);
  }

  private invalidate(module: EnvironmentModuleNode) {
    this.vite.environments.client.moduleGraph.invalidateModule(module);
  }

  /** Nothing can be shown yet, but the editor should still open, with the layers that are known. */
  private placeholder(file: string, { revision, shown }: Version): Version {
    const none: WireModel = { version: 2, revision, layers: [], file };
    const { model, source } =
      shown?.model.revision === revision ? shown : { model: none, source: "" };
    return {
      revision,
      code: `export default function Screen() { return null }\n`,
      tail: register(model, source),
      shown: { model, source },
      empty: true,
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
      client.moduleGraph.updateModuleTransformResult(
        module,
        result && withOwnTime(result, module.url, module.lastHMRTimestamp),
      );
    }
  }
}

/**
 * From Vite 8 on, a module with components imports itself. It was transformed before it got the time
 * of this update, so it would import the version before it. If that one could not be loaded, neither
 * could this one and any after it.
 */
export function withOwnTime<T extends { code: string; etag?: string }>(
  result: T,
  url: string,
  time: number,
): T {
  const [path, query] = url.split("?");
  const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const end = query ? `\\?(?:t=\\d+&)?${escaped(query)}` : "(?:\\?t=\\d+)?";
  const own = new RegExp(
    `(\\bfrom\\s*|\\bimport\\s*)(["'])${escaped(path)}${end}\\2`,
    "g",
  );
  const now = `${path}?t=${time}${query ? `&${query}` : ""}`;
  const code = result.code.replace(
    own,
    (_, start: string, quote: string) => start + quote + now + quote,
  );
  // Vite makes a tag from the code if there is none.
  return code === result.code ? result : { ...result, code, etag: undefined };
}

const keyOf = (path: string, revision: string) => `${revision} ${path}`;

/**
 * Tells `followScreen` what ran, once all of the module did. A frame still gets the changes of the
 * screens that it had before, because another window can go on with them.
 */
const register = (model: WireModel, source: string) =>
  // Engines parse a string much faster than the same objects in code.
  `\n;if ((globalThis.__noxOpen ?? ${JSON.stringify(model.file)}) === ${JSON.stringify(model.file)}) globalThis.__noxScreen = { model: JSON.parse(${JSON.stringify(JSON.stringify(model))}), source: ${JSON.stringify(source)}, ` +
  `parts: ${partsOf(model)}, url: import.meta.url, count: (globalThis.__noxScreen?.count ?? 0) + 1 };\n`;
/** The components of the module, also those that it does not export, to render one by itself. */
const partsOf = ({ components = [] }: WireModel) => {
  const names = components.flatMap(({ top, name }) => (top ? name : []));
  // Studio can have a model for code that could not be compiled.
  const parts = names.map(
    (name) => `${name}: typeof ${name} === "undefined" ? undefined : ${name}`,
  );
  return `{ ${parts.join(", ")} }`;
};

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
