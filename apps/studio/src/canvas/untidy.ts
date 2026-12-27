import { useDeferredValue, useMemo } from "react";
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
  type Context,
  type Finding,
} from "../state/tidy";
import { dom, useMeasured } from "./dom";
import { resolveCss } from "./preview";

/** What is untidy on the screen, with the values that the theme has in its frame. */

const measured = () => dom.link?.mirror?.snapshot.tokens;
const cssOf = (kind: ThemeTokenKind): Readonly<Record<string, string>> =>
  themeTokens[kind];
/** What Studio itself looks like says nothing about the app, so without a frame nothing is known. */
function contextFor(
  { file }: Pick<Model, "file">,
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
    declared: (layer) =>
      hasStyle(layer) ? declaredBy(layer, source, file) : [],
  };
}
const hasStyle = ({ opening }: Layer) => /\sstyle=/.test(opening);

type Shown = Pick<Model, "file" | "layers">;
/** What is untidy in a version of a screen, about some of its layers or all of them. */
export const untidyIn = (
  model: Shown,
  source: string,
  selection: readonly string[] = [],
) =>
  findingsIn(
    findUntidy(source, model.layers, contextFor(model as Model, source)),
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
export function useUntidy(selection: readonly string[]): readonly Finding[] {
  // Counting can wait while something is dragged.
  const model = useDeferredValue(useStudio((s) => s.model));
  const source = useDeferredValue(useStudio((s) => s.source));
  const tokens = useMeasured(tokenKey);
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
      tokens ? allOf(model, source, `${tokens} ${sheets}\n${source}`) : none,
    [model, source, tokens, sheets],
  );
  return useMemo(
    () => findingsIn(all, model.layers, selection),
    [all, model, selection],
  );
}
