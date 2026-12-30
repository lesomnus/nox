import {
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  themeTokens,
  type ThemeTokenKind,
} from "../../../../src/primitives/tokens";
import type { Layer, Model } from "../../../../tooling/catalog";
import {
  classesOfTag,
  declaredBy,
  useSheetFiles,
  useSheets,
} from "../state/sheets";
import { getSession, useStudio } from "../state/store";
import {
  findingsIn,
  findUntidy,
  readColor,
  type Around,
  type Context,
  type Finding,
} from "../state/tidy";
import { conditionalNotes, conditionalOf } from "./conditional";
import { dom, useMeasured } from "./dom";
import { resolveCss } from "./preview";

/** What is untidy on the screen, with the values that the theme has in its frame. */

const measured = () => dom.link?.mirror?.snapshot.tokens;
const cssOf = (kind: ThemeTokenKind): Readonly<Record<string, string>> =>
  themeTokens[kind];
/** What Studio itself looks like says nothing about the app, so without a frame nothing is known. */
function contextFor(
  { file, revision }: Pick<Model, "file" | "revision">,
  source: string,
  tokens = measured(),
): Context {
  return {
    px(kind, token) {
      const width = tokens?.[cssOf(kind)[token]] ?? "";
      return /^[\d.]+px$/.test(width) ? parseFloat(width) : undefined;
    },
    color(value) {
      const css = cssOf("color");
      if (Object.hasOwn(css, value))
        return readColor(tokens?.[css[value]] ?? "");
      return (
        readColor(value) ?? readColor(resolveCss("color", value)?.color ?? "")
      );
    },
    around: (layer) => aroundOf(layer, revision),
    declared: (layer) =>
      hasStyle(layer) ? declaredBy(layer, source, file) : [],
    beaten(layer, name) {
      const at = inFrame(layer.id, revision);
      return at
        ? conditionalNotes(
            { ...layer, id: at.id },
            ...([name, at.revision, source, file] as const),
          ).filter((note) => note.beaten)
        : [];
    },
  };
}
let way: { from: string; to: string; follow?(id: string): string | null } = {
  from: "",
  to: "",
};
/** Finds the way between two versions once for all layers. */
function follow(id: string, from: string, to: string) {
  if (way.from !== from || way.to !== to || !way.follow)
    way = { from, to, follow: getSession().resolver(from, to) };
  return way.follow?.(id);
}
/**
 * What a layer is called in the version that the frame has. A slow one is behind for a while, and
 * what is around a layer hardly ever changes with an edit.
 */
function inFrame(id: string, revision: string) {
  const shown = dom.link?.mirror?.revision;
  if (!shown) return;
  const there = shown === revision ? id : follow(id, revision, shown);
  return there ? { id: there, revision: shown } : undefined;
}
/** The look of the layer that an element is directly in. */
function aroundOf({ id }: Layer, revision: string): Around | undefined {
  const at = inFrame(id, revision);
  const parent = at && dom.link?.mirror?.copies(at.id)[0]?.parent;
  const paint = parent?.id && !parent.instance ? parent.look.paint : undefined;
  if (!paint) return;
  const fontSize = parseFloat(paint.fontSize) || undefined;
  return { color: readColor(paint.color), fontSize };
}
/** What `aroundOf` says about the layers that it matters for. */
function surroundings({ layers, revision }: Model) {
  return layers
    .filter((l) =>
      l.fields.some((f) => /(color|size)$/i.test(f.name) && f.value),
    )
    .map((l) => JSON.stringify(aroundOf(l, revision)))
    .join();
}
/** The rules under a condition that some value wins over. */
const overridden = ({ layers, revision }: Model) =>
  layers
    .flatMap((l) => {
      const at = inFrame(l.id, revision);
      const rules = at
        ? conditionalOf(at.id, at.revision).filter((r) => r.beaten)
        : [];
      return rules.length ? [l.id, JSON.stringify(rules)] : [];
    })
    .join();
const hasStyle = ({ opening }: Layer) => /\sstyle=/.test(opening);

let lastAround: { of?: object; model?: Model; key: string } = { key: "" };
/** Both for a measurement, which is asked for much more often than it changes. */
function aroundKey(model: Model) {
  const of = dom.link?.mirror?.snapshot;
  if (of !== lastAround.of || model !== lastAround.model)
    lastAround = {
      ...{ of, model },
      key: `${surroundings(model)} ${overridden(model)}`,
    };
  return lastAround.key;
}

type Shown = Pick<Model, "file" | "layers" | "components"> & {
  revision?: string;
};
/** What is untidy in a version of a screen, about some of its layers or all of them. */
export const untidyIn = (
  model: Shown,
  source: string,
  selection: readonly string[] = [],
) =>
  findingsIn(
    findUntidy(
      source,
      model.layers,
      contextFor(model as Model, source),
      model.components,
    ),
    model.layers,
    selection,
  );

/** The tokens as a text, because each measurement brings new objects. */
let last: { tokens?: object; key: string } = { key: "" };
function tokenKey() {
  const tokens = measured();
  if (tokens !== last.tokens) last = { tokens, key: JSON.stringify(tokens) };
  return last.key;
}
const none: readonly Finding[] = [];
/** The frame shows a version sooner than that, unless something is wrong with it. */
const LATE_MS = 3000;
/** Whether the frame has a version, which tells what is around an element. */
function useDrawn({ revision }: Model) {
  const [late, setLate] = useState("");
  const drawn = useMeasured(() => {
    const mirror = dom.link?.mirror;
    return Number(!mirror || mirror.revision === revision);
  });
  useEffect(() => {
    if (drawn) return;
    const timer = setTimeout(() => setLate(revision), LATE_MS);
    return () => clearTimeout(timer);
  }, [drawn, revision]);
  return drawn || late === revision;
}
type Known = {
  model: Model;
  /** Everything else that the findings depend on. */
  key: string;
  found: readonly Finding[];
};
/**
 * What was found in the last version that the frame had as well. Until it has the next one, this
 * stays: an old file with a new frame, or the other way around, has findings that neither has.
 * Properties and the box for a request ask the same at the same time.
 */
let known: Known | undefined;
function knownOf(model: Model, source: string, key: string) {
  if (known?.model !== model || known.key !== key)
    known = { model, key, found: untidyIn(model, source) };
  return known;
}

/** Findings that somebody applied, until there is a version without them. */
type Applied = { at: string; keys: readonly string[]; saved: boolean };
let applied: readonly Applied[] = [];
const listeners = new Set<() => void>();
const onApplied = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};
function setApplied(next: readonly Applied[]) {
  applied = next;
  for (const notify of listeners) notify();
}
const keyOf = ({ kind, layers, property, has }: Finding, ids = layers) =>
  JSON.stringify([kind, ids, property, has]);
/** Takes findings of a version off the list at once, and back onto it if that is not saved. */
export async function whileApplied(
  findings: readonly Finding[],
  at: string,
  saving: Promise<boolean>,
) {
  const one = { at, keys: findings.map((f) => keyOf(f)), saved: false };
  setApplied([...applied, one]);
  const done = await saving.catch(() => false);
  setApplied(
    applied.flatMap((a) =>
      a !== one ? [a] : done ? [Object.assign(one, { saved: true })] : [],
    ),
  );
  return done;
}
/** Which of them a version still has although they are applied. */
function stillIn({ model, found }: Known, { at, keys }: Applied) {
  const all = new Set(keys);
  return found.filter((f) => {
    if (at === model.revision) return all.has(keyOf(f));
    // An edit can give the layers other names.
    const ids = f.layers.map((id) => follow(id, model.revision, at) ?? id);
    return all.has(keyOf(f, ids));
  });
}
/** Whether a version can tell that an edit is in it. */
const isOver = ({ model }: Known, { saved }: Applied) =>
  saved && getSession().getState().revision === model.revision;
function withoutApplied(now: Known) {
  const gone = new Set(
    applied.filter((a) => !isOver(now, a)).flatMap((a) => stillIn(now, a)),
  );
  return gone.size ? now.found.filter((f) => !gone.has(f)) : now.found;
}

/** The same for the screen as it is now, following every edit. */
export const useUntidy = (selection: readonly string[]) =>
  useUntidyNow(selection).findings;
const noLayers: readonly Layer[] = [];
/** With the version that the findings are about, which can be the one before for a moment. */
export function useUntidyNow(selection: readonly string[]): {
  findings: readonly Finding[];
  layers: readonly Layer[];
  revision: string;
} {
  // Counting can wait while something is dragged.
  const model = useDeferredValue(useStudio((s) => s.model));
  const source = useDeferredValue(useStudio((s) => s.source));
  const drawn = useDrawn(model);
  const tokens = useMeasured(tokenKey);
  const around = useMeasured(() => aroundKey(model));
  // The style sheets that a `style` could repeat.
  const paths = useMemo(
    () => [
      ...new Set(
        model.layers
          .filter(hasStyle)
          .flatMap((l) => classesOfTag(l.opening, source, model.file))
          .map((c) => c.path),
      ),
    ],
    [model, source],
  );
  const opened = useSheets(paths);
  const files = useSheetFiles(paths.map((p) => opened[p]?.document ?? ""));
  const sheets = files.map((f) => f?.revision).join(" ");
  const pending = useSyncExternalStore(onApplied, () => applied);
  const now =
    drawn && tokens
      ? knownOf(model, source, `${tokens} ${around} ${sheets}\n${source}`)
      : known?.model.file === model.file
        ? known
        : undefined;
  useEffect(() => {
    if (now && applied.some((a) => isOver(now, a)))
      setApplied(applied.filter((a) => !isOver(now, a)));
  }, [now, pending]);
  return useMemo(
    () => ({
      findings: now
        ? findingsIn(withoutApplied(now), now.model.layers, selection)
        : none,
      layers: now?.model.layers ?? noLayers,
      revision: now?.model.revision ?? "",
    }),
    [now, pending, selection],
  );
}
