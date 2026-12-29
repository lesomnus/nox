import { moduleOf, type Layer } from "../../../../tooling/catalog";
import type { AnyCommand } from "../client/protocol";
import { classesOfSheet, isModule, sheetImports } from "../source/sheet-names";
import { problem } from "../source/value";
import { appInfo, appProject } from "./app";
import { cssFor, kebab } from "./give-way";
import { sourceName } from "./html";
import { partsOf } from "./conditional";
import { splitName } from "./parts";
import { withScope } from "./shared";
import {
  besideFor,
  declared,
  openSheet,
  whenSheetFree,
  type PlainSheet,
} from "./sheets";
import {
  getState,
  isReviewing,
  nameOfLayer,
  notify,
  runCode,
  type Value,
} from "./store";

/*
 * Gives an element a class of its own. A `style` counts at every width and on hover, so without a
 * class there is no place for a value that should not.
 */

/** Where a class can go: the style sheet that a screen uses already. */
export type ClassHome = {
  path: string;
  /** The name that the screen has for a CSS Module. */
  module?: string;
};
export function homeFor(
  source: string,
  screen: string,
  plain: readonly PlainSheet[],
): ClassHome | undefined {
  for (const [module, specifier] of sheetImports(source)) {
    const path = moduleOf(appProject(), screen, specifier);
    if (path.startsWith("/") && isModule(path))
      return { path: path.slice(1), module };
  }
  const folder = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
  const beside = plain.filter((s) => folder(s.path) === folder(screen));
  const path = (beside.at(-1) ?? plain.at(-1))?.path;
  return path === undefined ? undefined : { path };
}

/** Whether an element has nothing that a rule could be for. Tailwind has a way of its own. */
export function needsClass(layer: Layer) {
  const field = layer.fields.find((f) => f.name === "className");
  return (
    !!layer.html &&
    !appInfo().tailwind &&
    !!field &&
    !field.locked &&
    field.value === undefined
  );
}

const spoken: Readonly<Record<string, string>> = {
  ...{ div: "box", span: "text", p: "text", a: "link", img: "image" },
  ...{ ul: "list", ol: "list", li: "item", hr: "line", em: "text" },
  ...{ h1: "title", h2: "heading", h3: "heading", h4: "heading" },
};
/** A name for the class, from what people call the layer, that nothing has yet. */
export function classNameFor(
  name: string,
  taken: readonly string[],
  isInCode: boolean,
) {
  const words = (Object.hasOwn(spoken, name) ? spoken[name] : name)
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z\d]+/)
    .filter(Boolean)
    .slice(0, 4);
  while (words.length && /^\d/.test(words[0])) words.shift();
  if (!words.length) words.push("box");
  // `styles.cardTitle` needs no quotes.
  const own = isInCode
    ? words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w)).join("")
    : words.join("-");
  for (let i = 1; ; i++) {
    const next = i === 1 ? own : isInCode ? `${own}${i}` : `${own}-${i}`;
    if (!taken.includes(next)) return next;
  }
}

/** What the `style` of an element says that a rule can say as well. */
export function movableStyles(layer: Layer) {
  return layer.fields
    .flatMap((field) => {
      const source = sourceName(layer, field.name);
      if (!source.startsWith("style/") || field.locked || field.parts)
        return [];
      const style = source.slice("style/".length);
      const css = cssFor(style, field);
      const name = kebab(style);
      const spec = declared(name)?.spec;
      // What a rule cannot say stays where it is.
      return css !== undefined && spec && !problem(spec, css)
        ? [{ source, name, css }]
        : [];
    })
    .sort((a, b) => sizeOf(b.name) - sizeOf(a.name));
}
/** `padding` has to come before `padding-left`, which is about less of it. */
const sizeOf = (name: string) =>
  partsOf(name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())).length;

const listed = (names: readonly string[]) =>
  names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
    : names.join("");

/** Makes a class with what the `style` says, in one step. Tells why that did not work. */
export async function giveClass(
  layer: Layer,
  home: ClassHome,
  plain: readonly PlainSheet[],
): Promise<string | undefined> {
  const { revision } = getState().model;
  if (isReviewing(getState()))
    return "Accept or discard the draft of the assistant first.";
  const { file, reason } = await openSheet(home.path);
  if (!file) return reason ?? `${home.path} could not be read.`;
  if (file.broken)
    return `${home.path} has a syntax error on line ${file.brokenLine}. Fix it first.`;
  await whenSheetFree(file.document);
  const taken = [
    ...classesOfSheet(file.source),
    ...(home.module ? [] : plain.flatMap((s) => s.classes)),
  ];
  const name = classNameFor(nameOfLayer(layer), taken, !!home.module);
  const styles = movableStyles(layer);
  const { id } = layer;
  const { layers } = getState().model;
  const commands: AnyCommand[] = [
    home.module
      ? {
          ...{ type: "set_attribute", id, name: "className" },
          code: `${home.module}.${name}`,
        }
      : withScope({ type: "class", id, add: [name] }, layers),
    ...styles.map(({ source }): AnyCommand => {
      const { name, path } = splitName(source);
      return withScope({ type: "unset", id, name, path }, layers);
    }),
  ];
  const values: Record<string, Value> = {};
  for (const { name, css } of styles) values[name] = css;
  const sheet = home.path.split("/").at(-1);
  const saved = await runCode(
    commands,
    `Give it the class .${name}`,
    revision,
    {
      beside: besideFor(file.document, name, values),
    },
  );
  if (saved)
    notify(
      styles.length
        ? `Wrote .${name} in ${sheet} with the ${listed(styles.map((s) => s.name))} that this element had for itself.`
        : `Wrote .${name} in ${sheet}. It says nothing yet.`,
    );
}
