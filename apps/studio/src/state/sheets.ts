import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  htmlInfo,
  moduleOf,
  type Layer,
  type NodeCommand,
  type PropField,
  type WireLayer,
} from "../../../../tooling/catalog";
import type { EditSession } from "../client/session";
import { isActive, working } from "../client/state";
import { hot } from "../client/hot";
import { StudioError, type Edit } from "../client/protocol";
import { dom, useMeasured } from "../canvas/dom";
import type { Deciding } from "../frame/protocol";
import { inspectSheet } from "../source/sheet";
import {
  classesIn,
  isModule,
  plainImports,
  sheetImports,
} from "../source/sheet-names";
import { appProject } from "./app";
import { siblingsOf } from "./tree";
import { keyOf, queryOf, queryWords, ruleFor } from "./queries";
import {
  deniedOffline,
  getSession,
  getState,
  notify,
  setState,
  useStudio,
  type Value,
} from "./store";

/*
 * The style sheets that an element takes its classes from: CSS Modules, and the plain CSS that the
 * screen imports. They are documents of the edit server like the screen, and an edit of one is a
 * step in the same history.
 */

/** A class of an element and the file that has its rules. */
export type SheetClass = { path: string; name: string };

/** The classes that the opening tag of an element names, in their order. */
export function classesOfTag(
  opening: string,
  source: string,
  file: string,
): SheetClass[] {
  const found = sheetImports(source).flatMap(([name, module]) => {
    const path = moduleOf(appProject(), file, module);
    // A package has style sheets of its own, which are not the app's to change.
    if (!path.startsWith("/") || !isModule(path)) return [];
    return classesIn(opening, name).map((c) => ({
      path: path.slice(1),
      name: c,
    }));
  });
  return found.filter(
    (a, i) =>
      found.findIndex((b) => a.path === b.path && a.name === b.name) === i,
  );
}

/** A file of plain CSS that the screen uses, with the classes that it has rules for. */
export type PlainSheet = { path: string; classes: string[] };
/** Those of one screen, in the order in which they count. */
let plain: { screen: string; sheets: PlainSheet[] } | undefined;
let asked = "";
/** Goes up when a style sheet or a module of the screen may be another one. */
let changes = 0;
const watchers = new Set<() => void>();
const watch = (notify: () => void) => {
  watchers.add(notify);
  return () => void watchers.delete(notify);
};
const tell = () => watchers.forEach((notify) => notify());
hot?.on("vite:afterUpdate", () => {
  changes++;
  tell();
});
export const useSheetChanges = () => useSyncExternalStore(watch, () => changes);
async function readPlainSheets(screen: string) {
  const answer = await fetch(
    `/__nox/style-sheets?path=${encodeURIComponent(screen)}`,
  ).catch(() => undefined);
  return answer?.ok ? ((await answer.json()) as PlainSheet[]) : [];
}
/** Undefined until the dev server has told which ones there are. */
export function usePlainSheets(wanted = true) {
  const screen = useStudio((s) => s.model.file);
  const saved = useStudio((s) => s.edit.savedRevision);
  // The dev server only knows what a screen imports once a frame has loaded it.
  const shown = useMeasured(() => dom.link?.mirror?.revision);
  const count = useSyncExternalStore(watch, () => changes);
  const now = useSyncExternalStore(watch, () => plain);
  useEffect(() => {
    if (!wanted) return;
    const question = [screen, saved, shown, count].join(" ");
    if (question === asked) return;
    asked = question;
    void readPlainSheets(screen).then((sheets) => {
      if (question !== asked) return;
      // Whoever reads them does not have to look again if nothing changed.
      if (JSON.stringify(plain) === JSON.stringify({ screen, sheets })) return;
      plain = { screen, sheets };
      tell();
    });
  }, [wanted, screen, saved, shown, count]);
  return now?.screen === screen ? now.sheets : undefined;
}
/** The classes that an element has as a text, without those that code decides about. */
export function literalClasses(layer: Layer) {
  const field = layer.fields.find((f) => f.name === "className");
  if (!field || (field.locked && !field.unlock)) return [];
  if (typeof field.value !== "string") return [];
  return [...new Set(field.value.split(/\s+/).filter(Boolean))];
}

/** Where the rule of a new class goes. */
export type ClassHome = {
  path: string;
  /** The name that the screen has for a CSS Module. */
  module?: string;
};
const folderOf = (path: string) => path.split("/").slice(0, -1);
/** How many folders are between two files. */
function distance(a: string, b: string) {
  const [from, to] = [folderOf(a), folderOf(b)];
  let same = 0;
  while (same < from.length && from[same] === to[same]) same++;
  return from.length + to.length - 2 * same;
}
/** The style of a whole app, which nobody expects the class of one element in. */
const isForAll = (path: string) =>
  /(^|[._-])(reset|normalize|preflight|globals?)[._-]/i.test(
    path.split("/").at(-1)!,
  );
/**
 * The one style sheet that a new class of a layer goes into, for everything that makes one. In this
 * order: a CSS Module that the screen takes classes from, plain CSS that the screen imports and has
 * classes of, a CSS Module that it only imports, and the nearest of the other files that it loads.
 * Of several, that which the layers next to this one use counts first. A class that is there as a
 * text needs `plain` CSS, because a CSS Module gives its classes other names.
 */
export function homeFor(
  { source, file, layers }: { source: string; file: string; layers: Layer[] },
  id: string,
  sheets: readonly PlainSheet[],
  only?: "plain",
): ClassHome | undefined {
  const near = layers.some((l) => l.id === id) ? siblingsOf(layers, id) : [];
  const pathOf = (module: string) => moduleOf(appProject(), file, module);
  const modules = only
    ? []
    : sheetImports(source).flatMap(([module, specifier]) => {
        const path = pathOf(specifier);
        // A package has style sheets of its own.
        if (!path.startsWith("/") || !isModule(path)) return [];
        const uses = (code: string) => classesIn(code, module).length;
        return {
          ...{ path: path.slice(1), module, uses: uses(source) },
          near: near.filter((l) => uses(l.opening)).length,
        };
      });
  const own = plainImports(source).map((m) => pathOf(m).replace(/^\//, ""));
  const plain = sheets.map(({ path, classes }) => {
    const isUsed = (l: Layer) =>
      literalClasses(l).some((name) => classes.includes(name));
    return {
      module: undefined,
      ...{ path, isOwn: own.includes(path), far: distance(path, file) },
      uses: layers.filter(isUsed).length,
      near: near.filter(isUsed).length,
    };
  });
  type Used = { near: number; uses: number };
  // What comes later counts more, so it is the better one of two that are alike.
  const mostUsed = <T extends Used>(all: T[]) =>
    all
      .filter((s) => s.uses)
      .reverse()
      .sort((a, b) => b.near - a.near || b.uses - a.uses)[0];
  const local = plain.filter((s) => !isForAll(s.path));
  const nearest = (local.length ? local : plain)
    .reverse()
    .sort((a, b) => a.far - b.far || Number(b.isOwn) - Number(a.isOwn))[0];
  const found =
    mostUsed(modules) ??
    mostUsed(local.filter((s) => s.isOwn)) ??
    modules.at(-1) ??
    nearest;
  if (!found) return;
  const { path, module } = found;
  return { path, ...(module && { module }) };
}

export type SheetFile = {
  document: string;
  path: string;
  revision: string;
  source: string;
  rules: WireLayer[];
  broken: boolean;
  brokenLine?: number;
};
const read = new Map<string, SheetFile>();
function fileOf(document: string): SheetFile | undefined {
  const { state } = getSession().client;
  const known = state?.documents[document];
  const now = state && working(state, document);
  if (!known || known.deleted || !now) return;
  const { revision, source } = now;
  const last = read.get(document);
  if (last?.revision === revision) return last;
  const { wire, ...syntax } = inspectSheet(source, known.path, revision);
  const file = {
    ...{ document, path: known.path, revision, source },
    ...{ rules: wire.layers, ...syntax },
  };
  read.set(document, file);
  return file;
}
/** The latest content of a style sheet, for what happens after an edit. */
export const sheetNow = (document: string) => fileOf(document);
const listen = (notify: () => void) => getSession().client.listen(notify);
/** The same for several of them, in the same order. */
export function useSheetFiles(documents: readonly string[]) {
  useSyncExternalStore(listen, () =>
    documents.map((d) => fileOf(d)?.revision).join(" "),
  );
  return documents.map(fileOf);
}
export const fileAt = (path: string) => {
  const documents = Object.values(getSession().client.state?.documents ?? {});
  const document = documents.find((d) => d.path === path);
  return document && fileOf(document.id);
};
/** Those of these paths that something has opened already. */
export function useOpenedFiles(paths: readonly string[]) {
  useSyncExternalStore(listen, () =>
    paths.map((path) => fileAt(path)?.revision).join(" "),
  );
  return paths.flatMap((path) => fileAt(path) ?? []);
}
/** The latest content of a style sheet that is open on the edit server. */
export const useSheetFile = (document: string | undefined) =>
  useSyncExternalStore(listen, () =>
    document === undefined ? undefined : fileOf(document),
  );

/**
 * Counts the steps in the style sheets of the screen as its own, also those from before the page or
 * the server started anew. The edit server knows every file that still has steps.
 */
export function followSheets(session: EditSession) {
  const { source, model } = session.getState();
  const paths = sheetImports(source).map(([, module]) =>
    moduleOf(appProject(), model.file, module).replace(/^\//, ""),
  );
  const follow = (paths: readonly string[]) => {
    const documents = Object.values(session.client.state?.documents ?? {});
    session.follow(
      documents.filter((d) => paths.includes(d.path)).map((d) => d.id),
    );
  };
  follow(paths);
  void readPlainSheets(model.file).then((sheets) =>
    follow(sheets.map((s) => s.path)),
  );
}

/** Opens a style sheet and follows it, or tells why that did not work. */
export async function openSheet(
  path: string,
): Promise<{ file?: SheetFile; reason?: string }> {
  const session = getSession();
  try {
    const { document, seq } = await session.client.call("document.open", {
      path,
    });
    await session.client.reached(seq);
    session.follow([document.id]);
    return { file: fileOf(document.id) };
  } catch (e) {
    return { reason: (e as Error).message };
  }
}
/** Opens style sheets and follows them. A path without a file has a reason instead. */
export function useSheets(paths: readonly string[]) {
  const key = paths.join("\n");
  const [opened, setOpened] = useState<
    Record<string, { document?: string; reason?: string }>
  >({});
  const epoch = useSyncExternalStore(
    listen,
    () => getSession().client.state?.epoch,
  );
  useEffect(() => {
    let current = true;
    for (const path of key.split("\n").filter(Boolean))
      void openSheet(path).then(({ file, reason }) => {
        if (current)
          setOpened((all) => ({
            ...all,
            [path]: file ? { document: file.document } : { reason },
          }));
      });
    return () => void (current = false);
    // A server that was restarted knows none of them.
  }, [key, epoch]);
  return opened;
}

/** Where the classes of a style sheet are used. */
export type SheetUses = {
  /** How many elements in the source name a class, by file. */
  classes: Record<string, { path: string; count: number }[]>;
  /** Files whose code names a class, so that other elements can have it. */
  code: Record<string, string[]>;
  /** Files where code can choose any class. */
  dynamic: string[];
  /** Not all of the app could be read. */
  partial?: true;
};
const counted = new Map<string, SheetUses>();
/** Goes up when the uses of some style sheet were counted. */
let counts = 0;
export const useCounts = () => useSyncExternalStore(watch, () => counts);
/** How many elements have a class, or undefined until that is counted. */
export function usesOf(file: SheetFile, name: string) {
  const uses = counted.get(file.path);
  return uses && reachOf(uses, name, file);
}
async function countUses(path: string, signal?: AbortSignal) {
  const found = await fetch(
    `/__nox/style-uses?path=${encodeURIComponent(path)}`,
    { signal },
  )
    .then((r) => (r.ok ? (r.json() as Promise<SheetUses>) : undefined))
    .catch(() => undefined);
  if (found) {
    counted.set(path, found);
    counts++;
    tell();
  }
  // Without an answer nobody should wait for one.
  const none: SheetUses = { classes: {}, code: {}, dynamic: [], partial: true };
  return found ?? none;
}
/** Undefined until they are counted. */
export function useSheetUses(path: string) {
  // What the elements of the screen say changes with it.
  const saved = useStudio((s) => s.edit.savedRevision);
  const [uses, setUses] = useState(counted.get(path));
  useEffect(() => {
    const abort = new AbortController();
    setUses(counted.get(path));
    void countUses(path, abort.signal).then((found) => {
      if (!abort.signal.aborted) setUses(found);
    });
    return () => abort.abort();
  }, [path, saved]);
  return uses;
}

const listed = (files: readonly string[]) =>
  files.length > 3
    ? `${files.slice(0, 2).join(", ")} and ${files.length - 2} more files`
    : files.join(", ");
/** Whom a change of a class reaches: how many elements, and what is not known about others. */
export function reachOf(uses: SheetUses, name: string, file: SheetFile) {
  const own = <T>(all: Record<string, T[]>) =>
    Object.hasOwn(all, name) ? all[name] : [];
  const places = own(uses.classes);
  const count = places.reduce((sum, p) => sum + p.count, 0);
  const code = [...new Set([...own(uses.code), ...uses.dynamic])];
  const composed = file.rules.filter((r) =>
    r.fields.some(
      (f) =>
        f.name === "composes" &&
        !/\sfrom\s/.test(String(f.value)) &&
        String(f.value).split(/\s+/).includes(name),
    ),
  );
  const isGlobal = !isModule(file.path);
  const files = places.length > 1 ? ` in ${places.length} files` : "";
  const many = count > 1 && `used by ${count} elements${files}`;
  const text = [
    isGlobal &&
      `.${name} is global: an element of any file can have it, not only on this screen.`,
    many && code.length
      ? `${isGlobal ? "It" : `.${name}`} is ${many} and may be used through code in ${listed(code)}. A change applies to all of them.`
      : many
        ? `${isGlobal ? "It" : `.${name}`} is ${many}. A change applies to all of them.`
        : code.length
          ? `${isGlobal ? "It" : `.${name}`} may be used through code in ${listed(code)}, so other elements can have it.`
          : isGlobal && count && !uses.partial && "It is used by 1 element.",
    composed.length > 0 &&
      `${composed.map((r) => r.name).join(", ")} ${composed.length > 1 ? "take" : "takes"} it over as well.`,
    uses.partial && "Not all files could be read, and others may use it.",
  ]
    .filter(Boolean)
    .join(" ");
  const shared =
    count > 1 || code.length > 0 || composed.length > 0 || !!uses.partial;
  return { count, text, shared, exact: !code.length && !uses.partial };
}

/** The classes whose rules somebody agreed to change for every element that has them. */
const agreed = new Set<string>();
let answer: ((yes: boolean) => void) | undefined;
/** Answers `agreeTo`. */
export function settleRule(yes: boolean) {
  if (getState().dialog === "sheet") setState({ dialog: undefined });
  answer?.(yes);
  answer = undefined;
}
/** Asks once in a session before the canvas changes a rule that other elements have as well. */
export async function agreeTo(document: string, name: string) {
  const file = fileOf(document);
  if (!file) return false;
  const key = `${file.path} ${name}`;
  if (agreed.has(key)) return true;
  const { count, text, shared, exact } = reachOf(
    await countUses(file.path),
    name,
    file,
  );
  if (!shared) return true;
  answer?.(false);
  const all = count > 1 && exact ? `all ${count} elements` : `.${name}`;
  setState({
    dialog: "sheet",
    rule: {
      title:
        count > 1
          ? `This changes ${exact ? "" : "at least "}${count} elements`
          : "This can change other elements",
      text,
      yes: `Change ${all}`,
    },
  });
  const yes = await new Promise<boolean>((resolve) => (answer = resolve));
  if (yes) agreed.add(key);
  return yes;
}

/** Whether the selector of a rule is about a class. */
const mentions = (rule: WireLayer, name: string) =>
  new RegExp(`\\.${name.replace(/[$]/g, "\\$&")}(?![\\w-])`).test(rule.name);
/** The rules of a class, with what is nested in one of them, such as `&:hover`. */
export function rulesOf(file: SheetFile, name: string) {
  const own = file.rules.filter((rule) => mentions(rule, name));
  return file.rules.filter((rule, i) => {
    if (own.includes(rule)) return true;
    const parent = file.rules
      .slice(0, i)
      .reverse()
      .find((r) => r.depth < rule.depth);
    return !!parent && own.includes(parent) && rule.name.includes("&");
  });
}

export type RuleInQuery = {
  rule: WireLayer;
  /** The media query around it, as the file has it. */
  query?: string;
  /** Which one it is of several with the same selector that count at the same widths. */
  nth?: number;
};
/** The same by the media query around them, first those that are in none. */
export function rulesByQuery(file: SheetFile, name: string) {
  const found = new Map<string, RuleInQuery[]>([["", []]]);
  for (const rule of rulesOf(file, name)) {
    const query = queryOf(file.rules, rule);
    // The same query can be there twice, also in other words.
    const key = query ? keyOf(query) : "";
    found.set(key, [...(found.get(key) ?? []), { rule, query }]);
  }
  return [...found.values()].map((all) => ({
    query: all[0]?.query,
    rules: all.map((one, i): RuleInQuery => {
      const isTwin = (r: RuleInQuery) => r.rule.name === one.rule.name;
      return all.filter(isTwin).length > 1
        ? { ...one, nth: all.slice(0, i + 1).filter(isTwin).length }
        : one;
    }),
  }));
}

/**
 * What the classes of an element say, from the style sheets that are open on the edit server. Only
 * rules that every element with the class has, and not those for a state or a width.
 */
export function declaredBy(layer: Layer, source: string, screen: string) {
  return classesOfTag(layer.opening, source, screen).flatMap(({ path, name }) =>
    (ruleFor(fileAt(path)?.rules ?? [], name)?.fields ?? []).map((f) => ({
      name: f.name,
      value: String(f.value),
    })),
  );
}

const camel = (name: string) =>
  name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
/** What the property of a declaration takes, under the name it has in a `style`. */
export function declared(name: string) {
  const key = camel(name);
  const style = htmlInfo("div")!.props.style;
  const fields = "fields" in style ? style.fields : {};
  const spec = (fields as Record<string, PropField>)[key];
  return spec && { key, spec };
}

/** Waits until neither another window nor an agent changes the file. */
export async function whenSheetFree(document: string) {
  const { client } = getSession();
  const busy = () => {
    const { state } = client;
    if (!state || !state.documents[document]) return undefined;
    const lease = state.leases[document];
    const task = state.tasks.find(
      (t) => isActive(t) && t.attached.includes(document),
    );
    const owner = task?.actor ?? lease?.owner;
    return owner === undefined || owner === client.session
      ? undefined
      : (state.sessions[owner]?.label ?? "Somebody else");
  };
  const who = busy();
  if (!who) return;
  const tell = setTimeout(
    () =>
      notify(
        `${who} is editing this style sheet. What you typed is saved then.`,
      ),
    300,
  );
  await new Promise<void>((resolve) => {
    const stop = client.listen(() => {
      if (busy()) return;
      stop();
      resolve();
    });
  });
  clearTimeout(tell);
}

/** How long the screen takes to load the style sheet that was saved. */
export const RELOAD_MS = 400;

type Values = Readonly<Record<string, Value | undefined>>;
/** Whether a rule says nothing once it lost what has no value here. A comment is something. */
function isEmptied(file: SheetFile, rule: WireLayer, values: Values) {
  const names = rule.fields.map((f) => f.name);
  return (
    names.length > 0 &&
    rule.openingEnd >= rule.end &&
    Object.values(values).every((value) => value === undefined) &&
    names.every((name) => Object.hasOwn(values, name)) &&
    !file.source.slice(rule.start, rule.end).includes("/*")
  );
}
/**
 * What sets the declarations of a rule. One that is not there yet is made with them, and one in a
 * query goes with its last one.
 */
function commandsFor(
  file: SheetFile,
  rule: WireLayer | undefined,
  className: string,
  values: Values,
  query?: string,
  goes = !!query,
) {
  if (rule && goes && isEmptied(file, rule, values))
    return [{ type: "remove", id: rule.id } satisfies NodeCommand];
  return Object.entries(values).flatMap(([name, value]): NodeCommand[] => {
    if (rule)
      return value === undefined
        ? [{ type: "unset", id: rule.id, name }]
        : [{ type: "set", id: rule.id, name, value }];
    if (value === undefined) return [];
    const within = query && { query: query.replace(/^@media\s*/i, "") };
    return [{ type: "rule", id: `.${className}`, ...within, name, value }];
  });
}
/** Whether a rule for a class in a query can be changed, or made because there is none. */
export function canHold(file: SheetFile, className: string, query?: string) {
  const isOne = (rule: WireLayer) => {
    const around = queryOf(file.rules, rule);
    return (
      rule.name === `.${className}` &&
      (query ? around === query : !rule.depth && !around)
    );
  };
  return (
    !!ruleFor(file.rules, className, query) ||
    (!file.broken && !file.rules.some(isOne))
  );
}

/**
 * The edits that give a class some declarations, for a step that changes a screen as well. Makes the
 * rule if there is none.
 */
export function besideFor(
  document: string,
  className: string,
  values: Values,
  query?: string,
) {
  return (): Edit[] => {
    const file = fileOf(document);
    if (!file || !canHold(file, className, query))
      throw new StudioError(
        "edit_rejected",
        `The rule of .${className} is gone or changed.`,
      );
    const { revision } = file;
    const rule = ruleFor(file.rules, className, query);
    const commands = commandsFor(file, rule, className, values, query);
    const made: NodeCommand[] = commands.length
      ? commands
      : [{ type: "rule", id: `.${className}` }];
    return made.map((c) => ({ document, revision, ...c }));
  };
}

/**
 * Lets a declaration of a class count in another media query, or at every width without one. With
 * `keep` it stays where it is as well, so that the other one can get another value.
 */
export function moveDeclaration(
  document: string,
  className: string,
  name: string,
  from: string | undefined,
  to: string | undefined,
  keep = false,
): Promise<boolean> {
  const done = edited.then(async () => {
    if (deniedOffline()) return false;
    await whenSheetFree(document);
    const file = fileOf(document);
    const rule = file && ruleFor(file.rules, className, from);
    const value = rule?.fields.find((f) => f.name === name)?.value;
    if (!rule || value === undefined || !canHold(file, className, to)) {
      notify(`The rule of .${className} is gone or changed.`, "error");
      return false;
    }
    const words = to ? queryWords(to) : "at every width";
    return getSession()
      .editSheet(
        document,
        file.revision,
        [
          ...commandsFor(
            file,
            ruleFor(file.rules, className, to),
            className,
            { [name]: value as Value },
            to,
          ),
          ...(keep
            ? []
            : commandsFor(
                file,
                rule,
                className,
                { [name]: undefined },
                from,
                // The class has a rule elsewhere then.
                true,
              )),
        ],
        keep
          ? `Add ${name} of .${className} ${words}`
          : `Let ${name} of .${className} count ${to ? "only " : ""}${words}`,
        `${document} .${className} ${from ?? ""}`,
      )
      .then(
        () => true,
        () => false,
      );
  });
  edited = done.catch(() => {});
  return done;
}

/** Ends when the page knows of the edits so far. */
let edited: Promise<unknown> = Promise.resolve();
/**
 * Sets declarations of a class, or removes those without a value. `was` is what they said when
 * somebody began to change them. If another window changed one since, nothing is saved, as with a
 * property. `query` names the media query that the rule is in, without one it is that for every
 * width. With `make` it is made if there is none.
 */
export function setDeclarations(
  ...change: Parameters<typeof changeRule>
): Promise<boolean> {
  // The next edit needs the revision that the one before made.
  const done = edited.then(() => changeRule(...change));
  edited = done.catch(() => {});
  return done;
}
async function changeRule(
  document: string,
  className: string,
  values: Readonly<Record<string, Value | undefined>>,
  was?: Readonly<Record<string, string | undefined>>,
  query?: string,
  make = false,
) {
  // The rule can be another one once the server is back.
  if (deniedOffline()) return false;
  await whenSheetFree(document);
  const file = fileOf(document);
  const rule = file && ruleFor(file.rules, className, query);
  const called = `.${className}${query ? ` ${queryWords(query)}` : ""}`;
  if (!file || (!rule && !(make && canHold(file, className, query)))) {
    notify(`The rule of ${called} is gone or changed.`, "error");
    return false;
  }
  const saidOf = (name: string) => {
    const now = rule?.fields.find((f) => f.name === name)?.value;
    return now === undefined ? undefined : String(now);
  };
  const commands = commandsFor(file, rule, className, values, query);
  if (!commands.length) return true;
  const [name] =
    Object.entries(values).find(([, value]) => value !== undefined) ??
    Object.entries(values)[0];
  const removes = values[name] === undefined;
  const summary = `${removes ? "Remove" : "Set"} ${name} ${removes ? "from" : "of"} ${called}`;
  const sheet = `${document} .${className} ${query ?? ""}`;
  if (was && Object.keys(was).some((name) => was[name] !== saidOf(name))) {
    getSession().refuseSheet(sheet, commands, summary);
    return false;
  }
  return getSession()
    .editSheet(document, file.revision, commands, summary, sheet)
    .then(
      () => true,
      () => false,
    );
}

/**
 * Writes an empty rule for a class into a style sheet, after the last one unless others already name
 * the class, as one step in the history.
 * Returns whether that worked. A rule that is there by then stays as it is.
 */
export function createRule(document: string, className: string) {
  const done = edited.then(async () => {
    if (deniedOffline()) return false;
    await whenSheetFree(document);
    const file = fileOf(document);
    if (file && rulesOf(file, className).length) return true;
    if (!file || file.broken) {
      const name = file?.path.split("/").at(-1) ?? "The style sheet";
      notify(`${name} cannot take a rule for .${className}.`, "error");
      return false;
    }
    return getSession()
      .editSheet(
        document,
        file.revision,
        [{ type: "rule", id: `.${className}` }],
        `Create .${className}`,
        `${document} .${className}`,
      )
      .then(
        () => true,
        () => false,
      );
  });
  edited = done.catch(() => {});
  return done;
}

/** The classes that the frame has no rule for, in the CSS of whatever it has loaded. */
let bare: { of: string; names: readonly string[] } | undefined;
let wondered = "";
/**
 * The classes of a layer that nothing on the page has a rule for, and the style sheet that could have
 * one. Classes with another way to be
 * written, such as `md:p-8`, are not meant.
 */
export function useBareClasses(layer: Layer) {
  const screen = useStudio((s) => s.model.file);
  const source = useStudio((s) => s.source);
  const layers = useStudio((s) => s.model.layers);
  const width = useStudio((s) => s.frameWidth);
  const sheets = usePlainSheets();
  const shown = useMeasured(() =>
    dom.link?.settled ? dom.link.mirror?.revision : undefined,
  );
  const count = useSyncExternalStore(watch, () => changes);
  const now = useSyncExternalStore(watch, () => bare);
  const names = literalClasses(layer)
    .filter((name) => /^-?[A-Za-z_][\w-]*$/.test(name))
    .filter((name) => !sheets?.some(({ classes }) => classes.includes(name)))
    .join(" ");
  const of = names && sheets && shown ? [screen, shown, names].join(" ") : "";
  useEffect(() => {
    const question = `${of} ${count}`;
    if (!of || question === wondered) return;
    wondered = question;
    dom.link
      ?.capture({ width, rules: true, classes: names.split(" ") })
      .then((answer) => {
        // The code of the screen can say anything.
        if (question !== wondered || !Array.isArray(answer?.unstyled)) return;
        const said = answer.unstyled;
        bare = { of, names: names.split(" ").filter((n) => said.includes(n)) };
        tell();
      })
      // The next change is another try.
      .catch(() => {});
  }, [of, count]);
  return useMemo(() => {
    const at = { source, file: screen, layers };
    return {
      names: of && now?.of === of ? now.names : [],
      sheet: homeFor(at, layer.id, sheets ?? [], "plain")?.path,
    };
  }, [of, now, sheets, source, screen, layers, layer.id]);
}

const isDeciding = (one: Deciding) =>
  !!one &&
  typeof one.selector === "string" &&
  Number.isInteger(one.nth) &&
  [one.media, one.styles, one.important ?? []].every(
    (all) => Array.isArray(all) && all.every((a) => typeof a === "string"),
  ) &&
  (one.sheet === undefined || typeof one.sheet === "string");
/** What the frame said last about the rules that decide how an element looks. */
let decided: { of: string; rules: readonly Deciding[] } | undefined;
let decidingAsked = "";
/**
 * The rules that decide about a layer in the frame, as the browser sees it. Undefined until the
 * frame has told, while a new style sheet still comes, and for a layer that nobody asks about.
 */
export function useDeciding(layer: Layer | undefined, comes = false) {
  const id = layer?.id;
  const instance = useStudio((s) => s.instance);
  const revision = useStudio((s) => s.model.revision);
  const width = useStudio((s) => s.frameWidth);
  const shown = useMeasured(() => {
    const { settled, mirror } = dom.link ?? {};
    return settled && mirror?.revision === revision
      ? Math.round(mirror.snapshot.width)
      : undefined;
  });
  const count = useSyncExternalStore(watch, () => changes);
  const now = useSyncExternalStore(watch, () => decided);
  const of =
    id && shown && !comes
      ? [revision, id, instance, width, shown, count].join(" ")
      : "";
  useEffect(() => {
    if (!of || of === decidingAsked) return;
    decidingAsked = of;
    dom.link
      ?.capture({ width, rules: true, node: id, instance })
      .then((answer) => {
        if (of !== decidingAsked || !Array.isArray(answer?.deciding)) return;
        // The code of the screen can say anything.
        decided = { of, rules: answer.deciding.filter(isDeciding) };
        tell();
      })
      .catch(() => {});
  }, [of]);
  return of && now?.of === of ? now.rules : undefined;
}

/** The classes of a layer from its style sheets. Undefined until it is known where they are. */
export function useSheetClasses(layer: Layer): SheetClass[] | undefined {
  const source = useStudio((s) => s.source);
  const file = useStudio((s) => s.model.file);
  const sheets = usePlainSheets();
  const { opening } = layer;
  const literal = literalClasses(layer).join(" ");
  return useMemo(() => {
    const names = literal.split(" ").filter(Boolean);
    if (names.length && !sheets) return;
    return [
      ...classesOfTag(opening, source, file),
      ...(sheets ?? []).flatMap(({ path, classes }) =>
        names
          .filter((name) => classes.includes(name))
          .map((name) => ({ path, name })),
      ),
    ];
  }, [opening, source, file, sheets, literal]);
}
