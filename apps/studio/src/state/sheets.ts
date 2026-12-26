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
import { inspectSheet, isSheet } from "../source/sheet";
import { classesIn, sheetImports } from "../source/sheet-names";
import { appProject } from "./app";
import {
  deniedOffline,
  getSession,
  notify,
  useStudio,
  type Value,
} from "./store";

/*
 * The CSS Modules that an element takes its classes from. They are documents of the edit server
 * like the screen, and an edit of one is a step in the same history.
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
    if (!path.startsWith("/") || !isSheet(path)) return [];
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
const listen = (notify: () => void) => getSession().client.listen(notify);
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
  const documents = Object.values(session.client.state?.documents ?? {});
  session.follow(
    documents.filter((d) => paths.includes(d.path)).map((d) => d.id),
  );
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
    const session = getSession();
    for (const path of key.split("\n").filter(Boolean))
      session.client.call("document.open", { path }).then(
        ({ document, seq }) =>
          session.client.reached(seq).then(() => {
            session.follow([document.id]);
            if (current)
              setOpened((all) => ({
                ...all,
                [path]: { document: document.id },
              }));
          }),
        (e: Error) =>
          current &&
          setOpened((all) => ({ ...all, [path]: { reason: e.message } })),
      );
    return () => void (current = false);
    // A server that was restarted knows none of them.
  }, [key, epoch]);
  return opened;
}

/** Where the classes of a style sheet are used. */
export type SheetUses = {
  /** The places in the source, by class. */
  classes: Record<string, { path: string; count: number }[]>;
  /** Files where code chooses the class. */
  dynamic: string[];
};
const counted = new Map<string, SheetUses>();
/** Undefined until they are counted. */
export function useSheetUses(path: string) {
  // What the elements of the screen say changes with it.
  const saved = useStudio((s) => s.edit.savedRevision);
  const [uses, setUses] = useState(counted.get(path));
  useEffect(() => {
    const abort = new AbortController();
    setUses(counted.get(path));
    fetch(`/__nox/style-uses?path=${encodeURIComponent(path)}`, {
      signal: abort.signal,
    })
      .then((r) => (r.ok ? (r.json() as Promise<SheetUses>) : undefined))
      .catch(() => undefined)
      .then((found) => {
        if (abort.signal.aborted) return;
        if (found) counted.set(path, found);
        // Without an answer nobody should wait for one.
        setUses(found ?? { classes: {}, dynamic: [] });
      });
    return () => abort.abort();
  }, [path, saved]);
  return uses;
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
async function whenSheetFree(document: string) {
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

/**
 * Sets a declaration of a class, or removes it without a value. `was` is what it said when somebody
 * began to type. If another window changed it since, nothing is saved, as with a property.
 */
export async function setDeclaration(
  document: string,
  className: string,
  name: string,
  value: Value | undefined,
  was?: { value: string | undefined },
) {
  // The rule can be another one once the server is back.
  if (deniedOffline()) return false;
  await whenSheetFree(document);
  const file = fileOf(document);
  const rule = file?.rules.find((r) => !r.locked && r.name === `.${className}`);
  if (!file || !rule) {
    notify(`The rule of .${className} is gone or changed.`, "error");
    return false;
  }
  const now = rule.fields.find((f) => f.name === name)?.value;
  if (was && was.value !== (now === undefined ? undefined : String(now))) {
    getSession().refuse();
    return false;
  }
  const command: NodeCommand =
    value === undefined
      ? { type: "unset", id: rule.id, name }
      : { type: "set", id: rule.id, name, value };
  const what = value === undefined ? "Remove" : "Set";
  return getSession()
    .editSheet(
      document,
      file.revision,
      [command],
      `${what} ${name} ${value === undefined ? "from" : "of"} .${className}`,
    )
    .then(
      () => true,
      () => false,
    );
}

/** The classes of a layer from CSS Modules. */
export function useSheetClasses(layer: Layer) {
  const source = useStudio((s) => s.source);
  const file = useStudio((s) => s.model.file);
  const { opening } = layer;
  return useMemo(
    () => classesOfTag(opening, source, file),
    [opening, source, file],
  );
}
