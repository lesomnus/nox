import { useSyncExternalStore } from "react";
import type { Layer } from "../../../../tooling/catalog";
import {
  agreeTo,
  RELOAD_MS,
  rulesOf,
  setDeclarations,
  useSheetClasses,
  useSheetFiles,
  useSheets,
} from "../state/sheets";
import type { Value } from "../state/store";
import { clearPreview, clearPreviewAfter } from "./preview";

/*
 * The rule of a style sheet that an element has its look from. The handles on the canvas change it
 * there, as the section Style sheet does, instead of on the element.
 */
export type Declared = { name: string; value: string };
export type ClassRule = {
  /** The style sheet on the edit server. */
  document: string;
  className: string;
  /** What the rule says about what the handle changes, in its order. */
  declared: readonly Declared[];
};
type Found = { rule: ClassRule; locked: boolean };

/** The rule that a handle changes now, or changed a moment ago. */
let handled: ClassRule | undefined;
/** Call it when a handle is taken, so that it stays with its rule. */
export const holdRule = (rule: ClassRule | undefined) => void (handled = rule);
/** Whether a change is on its way. Until it is saved, nobody can tell what the next one starts from. */
let saving = false;
const watchers = new Set<() => void>();
const watch = (notify: () => void) => {
  watchers.add(notify);
  return () => void watchers.delete(notify);
};
function setSaving(next: boolean) {
  saving = next;
  for (const notify of watchers) notify();
}
/** The screen has the new style sheet by then. */
const SETTLED_MS = 5000;

/**
 * The rules of the classes of an element that have one of these declarations, in the order in which
 * they count. "unknown" until that can be told.
 */
export function useClassRules(
  layer: Layer,
  names: ReadonlySet<string>,
): readonly Found[] | "unknown" {
  const classes = useSheetClasses(layer);
  const opened = useSheets([...new Set((classes ?? []).map((c) => c.path))]);
  const files = useSheetFiles(
    (classes ?? []).map((c) => opened[c.path]?.document ?? ""),
  );
  const waits = useSyncExternalStore(watch, () => saving);
  if (!classes || waits) return "unknown";
  if (classes.some((c, i) => !files[i] && !opened[c.path]?.reason))
    return "unknown";
  return classes.flatMap(({ name }, i) =>
    (files[i] ? rulesOf(files[i], name) : []).flatMap((rule) => {
      const fields = rule.fields.filter((f) => names.has(f.name));
      if (!fields.length) return [];
      const declared = fields.map((f) => ({
        name: f.name,
        value: String(f.value),
      }));
      return [
        {
          rule: { document: files[i]!.document, className: name, declared },
          // The handles do not reach what counts at some widths only.
          locked:
            !!rule.locked || rule.depth > 0 || fields.some((f) => f.locked),
        },
      ];
    }),
  );
}
/**
 * The one of them that decides, given how the element looks. None if that is something that cannot
 * be edited, such as a rule for a width. `matches` tells for each part whether a rule says what the
 * screen shows, and undefined where only the app knows what the rule means.
 */
export function decidingRule(
  rules: readonly Found[],
  matches: (declared: readonly Declared[]) => readonly (boolean | undefined)[],
): ClassRule | undefined {
  const found = rules.map((f) => {
    const fits = matches(f.rule.declared);
    return { ...f, fits: fits.every(Boolean), differs: fits.includes(false) };
  });
  // The last one of those that say the same is the one that counts.
  const best = found.filter((f) => f.fits).at(-1);
  if (best) return best.locked ? undefined : best.rule;
  // The screen shows a drag before the file has it, and the file has it before the screen.
  const mine = found.find(
    ({ rule }) =>
      rule.document === handled?.document &&
      rule.className === handled.className,
  );
  if (mine && !mine.locked) return mine.rule;
  // Nothing else can be the reason for what cannot be read here, such as a variable of the app.
  const [only] = found;
  return found.length === 1 && !only.locked && !only.differs
    ? only.rule
    : undefined;
}

/** What a rule says after a change. */
export function changedRule(
  { declared }: Pick<ClassRule, "declared">,
  values: Readonly<Record<string, Value | undefined>>,
): Declared[] {
  const now = new Map(declared.map((d) => [d.name, d.value as Value]));
  for (const [name, value] of Object.entries(values)) {
    now.delete(name);
    if (value !== undefined) now.set(name, value);
  }
  return [...now].map(([name, value]) => ({
    name,
    value: typeof value === "number" ? `${value}px` : String(value),
  }));
}
/** Saves it, after asking if other elements have the class. */
export async function saveRule(
  rule: ClassRule,
  values: Record<string, Value | undefined>,
) {
  const { document, className, declared } = rule;
  const was = Object.fromEntries(declared.map((d) => [d.name, d.value]));
  setSaving(true);
  const saved = await agreeTo(document, className)
    .then((yes) => yes && setDeclarations(document, className, values, was))
    .finally(() => setSaving(false));
  if (saved) clearPreviewAfter(RELOAD_MS);
  else clearPreview();
  setTimeout(() => handled === rule && holdRule(undefined), SETTLED_MS);
}
