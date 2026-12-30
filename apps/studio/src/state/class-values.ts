import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  Layer,
  NodeCommand,
  Property,
  WireLayer,
} from "../../../../tooling/catalog";
import {
  clearPreview,
  clearPreviewAfter,
  previewProps,
  typeProps,
} from "../canvas/preview";
import { nodeOf } from "../canvas/dom";
import type { Deciding } from "../frame/protocol";
import { isModule } from "../source/sheet-names";
import { styleOf } from "./conditional";
import { movableStyles } from "./give-class";
import { kebab } from "./give-way";
import { fromSource, isUtility, toSource } from "./html";
import { splitName } from "./parts";
import {
  appliesAt,
  keyOf,
  partsIn,
  queryOf,
  queryWords,
  ruleFor,
  whenOf,
} from "./queries";
import { withScope } from "./shared";
import {
  agreeTo,
  besideFor,
  canHold,
  RELOAD_MS,
  setDeclarations,
  useCounts,
  useDeciding,
  useSheetChanges,
  usesOf,
  useSheetClasses,
  useSheetFiles,
  useSheets,
  whenSheetFree,
  type SheetClass,
  type SheetFile,
} from "./sheets";
import { wholeValues } from "./shorthand";
import {
  current,
  dragProps,
  getState,
  isReviewing,
  layerById,
  runCode,
  setProps,
  setState,
  useStudio,
  type PropsDrag,
  type Value,
} from "./store";

/*
 * An element that has a class says new things in the rule of the class. In its `style` they would
 * win over every media query and every state, so nothing could be another way on a phone. The
 * fields of the inspector show what the rules say as if the element said it, and write it there.
 */

/** The declaration that a field stands for. */
export type Origin = {
  file: SheetFile;
  className: string;
  /** The media query of the rule, if it does not count at every width. */
  query?: string;
  /** What the file says. */
  raw: string;
};
/** A class that can have new values. */
export type Home = { file: SheetFile; className: string };

const origins = new WeakMap<Property, Origin>();
/** The declaration of a class that a field shows, if it is not one of the element itself. */
export const originOf = (field: Property) => origins.get(field);

const spaced = (selector: string) =>
  selector.replace(/\s*([>+~,])\s*/g, " $1 ").replace(/\s+/g, " ");
/** A selector of the page as the file has it. A CSS Module calls its classes otherwise there. */
export function selectorIn(
  { selector, sheet }: Pick<Deciding, "selector" | "sheet">,
  classes: readonly SheetClass[],
) {
  if (!sheet || !isModule(sheet.split("?")[0])) return selector;
  const names = classes
    .filter(({ path }) => sheet.split("?")[0].endsWith(`/${path}`))
    .map(({ name }) => name)
    .sort((a, b) => b.length - a.length);
  return selector.replace(/\.((?:\\.|[\w-])+)/g, (all, own: string) => {
    const name =
      names.find((n) =>
        new RegExp(`(^|_)${n.replace(/[$]/g, "\\$&")}(_|$)`).test(own),
      ) ?? /^_(.+?)_[\w-]{4,}_\d+$/.exec(own)?.[1];
    return name ? `.${name}` : all;
  });
}
const flat = (text: string) => text.toLowerCase().replace(/\s+/g, "");
const sameQuery = (query: string | undefined, media: readonly string[]) => {
  if (!query || !media.length) return !query && !media.length;
  const said = `@media ${media[0]}`;
  return (
    media.length === 1 &&
    (keyOf(said) === keyOf(query) || flat(said) === flat(query))
  );
};
/** The rule in the files that the frame means. */
export function ruleBehind(
  one: Deciding,
  classes: readonly SheetClass[],
  files: readonly SheetFile[],
): { file: SheetFile; rule: WireLayer } | undefined {
  const selector = spaced(selectorIn(one, classes));
  const own = files.filter(({ path }) =>
    one.sheet?.split("?")[0].endsWith(`/${path}`),
  );
  // Vite puts what a style sheet imports into the one that imports it.
  for (const file of own.length ? [...own, ...files] : files) {
    const same = file.rules.filter(
      (rule) =>
        rule.depth < 2 &&
        !rule.name.startsWith("@") &&
        rule.name.split(",").some((n) => spaced(n.trim()) === selector) &&
        sameQuery(queryOf(file.rules, rule), one.media),
    );
    // The frame counts those with the same words, and `(width <= 640px)` is `(max-width: 640px)`.
    const said = flat(`@media ${one.media[0]}`);
    const alike = same.filter(
      (rule) => flat(queryOf(file.rules, rule) ?? "") === said,
    );
    const counted = alike.length ? alike : same;
    const rule = counted[one.nth - 1] ?? counted.at(-1);
    if (rule) return { file, rule };
  }
}

type Sources = {
  classes: readonly SheetClass[];
  files: readonly SheetFile[];
  /** What the frame says. Without it, only the rules for one class each are compared. */
  deciding?: readonly Deciding[];
  width: number;
};
/** The rule of a class that says a style as it counts now, as one declaration. */
export function declaredAt(style: string, from: Sources): Origin | undefined {
  const { classes, files, deciding, width } = from;
  const name = kebab(style);
  const read = (file: SheetFile, rule: WireLayer): Origin | undefined => {
    const field = rule.fields.find((f) => f.name === name);
    const className = rule.name.slice(1);
    const isOwn = classes.some(
      (c) => c.path === file.path && c.name === className,
    );
    if (rule.locked || !isOwn || !field || field.locked) return;
    return {
      ...{ file, className, raw: String(field.value) },
      query: queryOf(file.rules, rule),
    };
  };
  if (!deciding) {
    const found = classes.flatMap(({ path, name: className }) => {
      const file = files.find((f) => f.path === path);
      return (file?.rules ?? []).flatMap((rule) => {
        if (rule.name !== `.${className}`) return [];
        const query = queryOf(file!.rules, rule);
        const counts = !query || appliesAt(whenOf(query), width) === true;
        return (counts && read(file!, rule)) || [];
      });
    });
    return found.at(-1);
  }
  const parts = partsIn(style);
  return deciding
    .map((one) => ({
      behind: ruleBehind(one, classes, files),
      count: parts.filter((p) => one.styles.includes(p)).length,
    }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count)
    .flatMap(({ behind }) => (behind && read(behind.file, behind.rule)) || [])
    .at(0);
}
/**
 * The rule that decides about a declaration of another one, or "this" if it is that one itself.
 * Undefined while nobody knows, or if they share it.
 */
export function winnerIn(
  { classes, files, deciding }: Sources,
  own: { file: SheetFile; rule: WireLayer },
  name: string,
) {
  const parts = partsIn(name);
  const found = (deciding ?? [])
    .map((one) => ({
      behind: ruleBehind(one, classes, files),
      selector: selectorIn(one, classes),
      count: parts.filter((p) => one.styles.includes(p)).length,
    }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count);
  const isThis = ({ behind }: (typeof found)[number]) =>
    behind?.file.path === own.file.path && behind.rule.id === own.rule.id;
  if (found.some(isThis)) return "this";
  const all = found.reduce((sum, { count }) => sum + count, 0);
  return all === parts.length ? found[0] : undefined;
}
/** A rule that Studio cannot change, and that wins over whatever a rule for one class says. */
export function strongerThan(
  style: string,
  { classes, files, deciding }: Sources,
) {
  const parts = partsIn(style);
  return deciding?.find((one) => {
    if (!one.strong || !parts.some((p) => one.styles.includes(p))) return false;
    const rule = ruleBehind(one, classes, files)?.rule;
    return !rule || !!rule.locked;
  });
}

const lengths = /^(-?(?:\d+\.?\d*|\.\d+))(px)?$/;
/** What a declaration says, the way a field has it. */
function valueIn(layer: Layer, field: Property, raw: string): Value {
  const [, digits, unit] = lengths.exec(raw) ?? [];
  const isNumber = field.kind === "number" || field.kind === "space";
  const value =
    isNumber && digits && (unit || !Number(digits) || field.unit === "ratio")
      ? Number(digits)
      : raw;
  return fromSource(layer, field.name, value) as Value;
}
const isSaid = (field: Property) =>
  field.value !== undefined ||
  field.locked !== undefined ||
  !!field.parts ||
  field.utility !== undefined;

/** The same layer, with what the rules of its classes say in the fields that are empty. */
function withDeclared(layer: Layer, from: Sources): Layer {
  const inline = layer.fields.flatMap((f) => {
    const style = isSaid(f) && styleOf(layer, f.name);
    return style ? partsIn(style) : [];
  });
  const fields = layer.fields.map((field) => {
    const style = styleOf(layer, field.name);
    if (!style || isSaid(field) || isUtility(layer, field.name)) return field;
    // What the element says otherwise wins over it.
    if (partsIn(style).every((p) => inline.includes(p))) return field;
    const origin = declaredAt(style, from);
    if (!origin) return field;
    const lifted = {
      ...field,
      value: valueIn(layer, field, origin.raw),
    } as Property;
    origins.set(lifted, origin);
    return lifted;
  });
  return fields.some((f, i) => f !== layer.fields[i])
    ? { ...layer, fields }
    : layer;
}

export type ClassValues = Sources & {
  /** As the file has it. */
  saved: Layer;
  /** With what the classes say. */
  layer: Layer;
  /** The classes that can have new values, the one that fewest elements have first. */
  homes: readonly Home[];
  /** Where they go. None is the element itself. */
  home?: Home;
};
/** The elements that the inspector shows now and showed before, for a field that goes away late. */
let shown: readonly ClassValues[] = [];
const watchers = new Set<() => void>();
const watch = (notify: () => void) => {
  watchers.add(notify);
  return () => void watchers.delete(notify);
};
const shownAs = (id: string) => shown.find((s) => s.saved.id === id);
/** What the inspector shows for a layer. */
export const useClassValuesOf = (id: string) =>
  useSyncExternalStore(watch, () => shownAs(id));
/** The layer with what its classes say, if the inspector shows it so. */
export const layerShown = (id: string) => shownAs(id)?.layer;

const key = ({ file, className }: Home) => `${file.path} ${className}`;
export const homeKey = key;
/** Lets the new values of the selection go to a class, or to the element without one. */
export const sendNewValues = (home: Home | undefined) =>
  setState({
    newValues: { pick: getState().pick, to: home && key(home) },
  });

/**
 * Whether the page has yet to load a style sheet that was just saved. Until then its rules are
 * those from before.
 */
function useComing(paths: string, revisions: string) {
  const changes = useSheetChanges();
  const [late, setLate] = useState("");
  const last = useRef({ paths, revisions, changes: -1 });
  if (last.current.revisions !== revisions) {
    const isSame = last.current.paths === paths && !!last.current.revisions;
    last.current = { paths, revisions, changes: isSame ? changes : -1 };
  }
  const comes = last.current.changes === changes && late !== revisions;
  useEffect(() => {
    if (!comes) return;
    // The page can have been faster than the answer of the edit server.
    const timer = setTimeout(() => setLate(revisions), 2 * RELOAD_MS);
    return () => clearTimeout(timer);
  }, [comes, revisions]);
  return comes;
}

/** What the first part of the name of a helper is about, such as `p-4` and `text-muted`. */
const helpers: readonly [RegExp, RegExp][] = [
  [/^-?m[trblxyse]?-/, /^margin/],
  [/^p[trblxyse]?-/, /^padding/],
  [/^(min-|max-)?(w|h|size)-/, /^(min-|max-)?(width|height)$/],
  [/^(gap|space)-/, /gap$|^margin/],
  [/^text-/, /^(color|font-size|text-)/],
  [/^font-/, /^font-/],
  [/^bg-/, /^background/],
  [/^(rounded|radius)(-|$)/, /radius$/],
];
/**
 * Whether a class is a helper that says one thing, which its name tells, such as `.p-4` or `.flex`.
 * It is not a place for anything else.
 */
export function isHelper({ rules }: SheetFile, className: string) {
  const own = rules.filter((r) => r.name === `.${className}`);
  const said = own.flatMap((r) => r.fields);
  if (own.length !== 1 || said.length !== 1) return false;
  const [{ name, value }] = said;
  return (
    className === String(value) ||
    (className === "hidden" && value === "none") ||
    helpers.some(([call, about]) => call.test(className) && about.test(name))
  );
}
/**
 * Whether a class of an element is one that new values can go to. It has a rule of its own in a file
 * of the app that can be edited. One in `@layer`, or one that something else makes, such as a
 * framework, is not. A second rule would only win over it.
 */
export function isHome(file: SheetFile, className: string) {
  if (file.broken) return false;
  if (ruleFor(file.rules, className)) return true;
  const own = file.rules.filter((r) => r.name === `.${className}`);
  return (
    canHold(file, className) &&
    own.some((r) => !r.locked) &&
    own.every((r) => !r.depth || queryOf(file.rules, r))
  );
}

const none: readonly SheetClass[] = [];
/** Shows a layer with what its classes say. Anything but one element of HTML stays as it is. */
export function useClassValues(saved: Layer): ClassValues | undefined {
  const isOne = !!saved.html && !saved.id.includes(",");
  const found = useSheetClasses(saved) ?? none;
  const classes = isOne ? found : none;
  const paths = [...new Set(classes.map((c) => c.path))];
  const opened = useSheets(paths);
  const now = useSheetFiles(paths.map((p) => opened[p]?.document ?? ""));
  const revisions = now.map((f) => f?.revision).join(" ");
  const comes = useComing(paths.join(" "), revisions);
  const deciding = useDeciding(classes.length ? saved : undefined, comes);
  const width = useStudio((s) => s.frameWidth);
  const counts = useCounts();
  const wanted = useStudio((s) =>
    s.newValues?.pick === s.pick ? s.newValues : undefined,
  );
  const values = useMemo((): ClassValues | undefined => {
    if (!classes.length) return;
    const files = now.filter((f) => f !== undefined);
    const homes = classes
      .flatMap(({ path, name: className }): Home[] => {
        const file = files.find((f) => f.path === path);
        return file && isHome(file, className) ? [{ file, className }] : [];
      })
      .reverse()
      .map((home) => ({
        home,
        uses: usesOf(home.file, home.className)?.count ?? 0,
      }))
      .sort((a, b) => a.uses - b.uses)
      .map(({ home }) => home);
    const from: Sources = { classes, files, deciding, width };
    // A helper can be chosen, but nobody expects a width in `.p-4`.
    const home = !wanted
      ? homes.find((h) => !isHelper(h.file, h.className))
      : homes.find((h) => key(h) === wanted.to) ||
        (wanted.to ? homes[0] : undefined);
    const layer = home ? withDeclared(saved, from) : saved;
    return { ...from, saved, layer, homes, home };
    // The files are others with their revisions.
  }, [saved, classes, revisions, deciding, width, counts, wanted]);
  useLayoutEffect(() => {
    if (!values) {
      if (!shownAs(saved.id)) return;
      shown = shown.filter((s) => s.saved.id !== saved.id);
    } else {
      const others = shown.filter((s) => s.saved.id !== saved.id);
      shown = [values, ...others].slice(0, 2);
    }
    watchers.forEach((notify) => notify());
  }, [values, saved.id]);
  return values;
}

type Values = Readonly<Record<string, Value | undefined>>;
type Change = Home & { query?: string; css: Record<string, Value | undefined> };
/** The declarations that get these values, or nothing if the element has to say them itself. */
export function changesFor(
  { saved, layer, home, ...from }: ClassValues,
  given: Values,
): Change[] | undefined {
  const values = wholeOf(layer, given);
  const inline = saved.fields.flatMap((f) => {
    const style = isSaid(f) && styleOf(saved, f.name);
    return style ? [partsIn(style)] : [];
  });
  const changes: Change[] = [];
  const entries = Object.entries(values).map(([name, value]) => {
    const field = layer.fields.find((f) => f.name === name);
    return { name, value, field, origin: field && originOf(field) };
  });
  const first = entries.find((e) => e.origin)?.origin;
  for (const { name, value, field, origin } of entries) {
    const style = styleOf(layer, name);
    if (!field || !style || isUtility(saved, name)) return;
    if (!origin && isSaid(field)) return;
    const parts = partsIn(style);
    // What the element says about it would win.
    if (inline.some((said) => parts.every((p) => said.includes(p)))) return;
    if (!origin && value === undefined) continue;
    if (!origin && strongerThan(style, { ...from })) return;
    const place: (Home & { query?: string }) | undefined =
      origin ?? first ?? home;
    if (!place) return;
    const css = toSource(layer, name, value);
    if (typeof css === "boolean") return;
    const { file, className, query } = place;
    const known = changes.find(
      (c) => c.file === file && c.className === className && c.query === query,
    );
    const change: Change = known ?? { file, className, query, css: {} };
    if (!known) changes.push(change);
    change.css[kebab(style)] = css;
  }
  return changes.length ? changes : undefined;
}
/** Parts such as `border:color` as the whole, which a class may say. */
const wholeOf = (layer: Layer, values: Values) =>
  wholeValues(layer, values, () => nodeOf(layer.id)?.look.paint);

/**
 * The same as `setProps`, for the fields of the inspector: what an element has from its class
 * changes there, and so does what is new, unless somebody chose otherwise. `was` is what the rule
 * said when somebody began to type.
 */
export async function setValues(
  id: string,
  given: Parameters<typeof setProps>[1],
  at = getState().model.revision,
  was?: string,
): Promise<boolean> {
  const now = shownAs(current(id, at));
  // A list is a property of a component.
  const isPlain = Object.values(given).every((v) => typeof v !== "object");
  const values = given as Values;
  const changes = isPlain && now ? changesFor(now, values) : undefined;
  if (!now || !changes) return setProps(id, given, at);
  for (const { file, className } of changes)
    if (!(await agreeTo(file.document, className))) {
      clearPreview();
      return false;
    }
  // The element shows it until the page has the style sheet.
  const visible = Object.entries(wholeOf(now.layer, values)).filter(
    (entry): entry is [string, Value] => entry[1] !== undefined,
  );
  if (visible.length) previewProps(now.saved.id, Object.fromEntries(visible));
  else clearPreview();
  let saved = true;
  for (const { file, className, query, css } of changes) {
    const [name] = Object.keys(css);
    saved &&= await setDeclarations(
      file.document,
      className,
      css,
      was === undefined ? undefined : { [name]: was },
      query,
      true,
    );
  }
  if (saved) clearPreviewAfter(RELOAD_MS);
  else clearPreview();
  return saved;
}
/** `typeProps` for a field that can show what a class says. */
export function typeValues(id: string, values?: Record<string, Value>) {
  const layer = values && layerShown(id);
  typeProps(
    id,
    layer ? (wholeOf(layer, values) as Record<string, Value>) : values,
  );
}
/** `previewProps` for such a field. */
export function previewValues(id: string, values: Record<string, Value>) {
  const layer = layerShown(id);
  previewProps(
    id,
    layer ? (wholeOf(layer, values) as Record<string, Value>) : values,
  );
}
/** `dragProps` for such a field. A style sheet has no draft, so only the canvas follows. */
export function dragValues(id: string): PropsDrag {
  const at = getState().model.revision;
  let last: Record<string, Value> | undefined;
  let own: PropsDrag | undefined;
  return {
    update(values) {
      const now = shownAs(current(id, at));
      if (own || !now || !changesFor(now, values))
        return (own ??= dragProps(id)).update(values);
      last = values;
      typeValues(now.saved.id, values);
    },
    touch: () => own?.touch(),
    commit: () =>
      own
        ? own.commit()
        : last
          ? setValues(id, last, at)
          : Promise.resolve(true),
    cancel() {
      own?.cancel();
      if (last) clearPreview();
    },
    started: () => !!last || !!own?.started(),
  };
}

/** What a class says already about the values that move into its rule. */
export function replacedBy(
  { file, className }: Home,
  names: readonly string[],
  query?: string,
) {
  const said = ruleFor(file.rules, className, query)?.fields ?? [];
  return names.flatMap((name) => {
    const field = said.find((f) => f.name === name);
    return field ? [{ name, value: String(field.value) }] : [];
  });
}
/** The class with a rule that a value of the element itself keeps from counting, if there is one. */
export function shadowedBy(
  { saved, classes, files, homes, home }: ClassValues,
  name: string,
): (Home & { when: string }) | undefined {
  const style = styleOf(saved, name);
  if (!style) return;
  const parts = partsIn(style);
  const found = homes.flatMap((own) => {
    if (!classes.some((c) => c.name === own.className)) return [];
    const { rules } = files.find((f) => f === own.file) ?? own.file;
    return rules.flatMap((rule) => {
      const query = queryOf(rules, rule);
      const isOwn =
        rule.name === `.${own.className}` && (!rule.depth || !!query);
      const says = rule.fields.some((f) =>
        partsIn(f.name).some((p) => parts.includes(p)),
      );
      return isOwn && says
        ? [{ ...own, when: query ? queryWords(query) : "" }]
        : [];
    });
  });
  return found.find((f) => home && key(f) === key(home)) ?? found[0];
}

/**
 * Moves what the `style` of an element says into the rule of a class, or only some of it, as one
 * step. Tells why that did not work, unless somebody was told already.
 */
export async function moveToClass(
  layer: Layer,
  { file, className }: Home,
  names?: readonly string[],
): Promise<string | undefined> {
  const { revision, layers } = getState().model;
  if (isReviewing(getState()))
    return "Accept or discard the draft of the assistant first.";
  const { id } = layer;
  const styles = movableStyles(layerById(getState(), id) ?? layer).filter(
    ({ name }) => !names || names.includes(name),
  );
  if (!styles.length) return `Code decides about this value.`;
  const rule = ruleFor(file.rules, className);
  const values: Record<string, Value | undefined> = {};
  for (const { name, css } of styles) {
    // They would win over the one for all of them.
    for (const { name: part } of rule?.fields ?? [])
      if (part.startsWith(`${name}-`)) values[part] = undefined;
    values[name] = css;
  }
  if (!(await agreeTo(file.document, className))) return;
  await whenSheetFree(file.document);
  const what = names ? names.join(", ") : "the styles of this element";
  await runCode(
    styles.map(({ source }) => {
      const { name, path } = splitName(source);
      const unset: NodeCommand = { type: "unset", id, name, path };
      return withScope(unset, layers);
    }),
    `Move ${what} to .${className}`,
    revision,
    { beside: besideFor(file.document, className, values) },
  );
}
/** The names in CSS of what the element says itself and a class could say. */
export const movable = (layer: Layer) =>
  movableStyles(layer).map(({ name }) => name);
