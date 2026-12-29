import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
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
import { useStudio } from "../state/store";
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
    beaten: (layer, name) =>
      conditionalNotes(layer, name, revision, source, file).filter(
        (note) => note.beaten,
      ),
  };
}
/** The look of the layer that an element is directly in, if the frame shows this version. */
function aroundOf({ id }: Layer, revision: string): Around | undefined {
  const mirror = dom.link?.mirror;
  if (!mirror || mirror.revision !== revision) return;
  const parent = mirror.copies(id)[0]?.parent;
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
      const rules = conditionalOf(l.id, revision).filter((r) => r.beaten);
      return rules.length ? [l.id, JSON.stringify(rules)] : [];
    })
    .join();
const hasStyle = ({ opening }: Layer) => /\sstyle=/.test(opening);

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
// Properties and the box for a request ask the same at the same time.
let known: { model?: Model; key: string; found: readonly Finding[] } = {
  key: "",
  found: none,
};
function allOf(model: Model, source: string, key: string) {
  if (known.model !== model || known.key !== key)
    known = { model, key, found: untidyIn(model, source) };
  return known.found;
}
/** The same for the screen as it is now, following every edit. */
export const useUntidy = (selection: readonly string[]) =>
  useUntidyNow(selection).findings;
/** With the version that the findings are about, which can be the one before for a moment. */
export function useUntidyNow(selection: readonly string[]): {
  findings: readonly Finding[];
  revision: string;
} {
  // Counting can wait while something is dragged.
  const newest = {
    model: useDeferredValue(useStudio((s) => s.model)),
    source: useDeferredValue(useStudio((s) => s.source)),
  };
  // What is found before the frame has a version is not all of it, or too much. That would show
  // for a moment, and everything would be read twice.
  const drawn = useDrawn(newest.model);
  const before = useRef(newest);
  if (drawn || before.current.model.file !== newest.model.file)
    before.current = newest;
  const { model, source } = before.current;
  const tokens = useMeasured(tokenKey);
  const around = useMeasured(
    () => `${surroundings(model)} ${overridden(model)}`,
  );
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
  const all = useMemo(
    () =>
      tokens
        ? allOf(model, source, `${tokens} ${around} ${sheets}\n${source}`)
        : none,
    [model, source, tokens, around, sheets],
  );
  return useMemo(
    () => ({
      findings: findingsIn(all, model.layers, selection),
      revision: model.revision,
    }),
    [all, model, selection],
  );
}
