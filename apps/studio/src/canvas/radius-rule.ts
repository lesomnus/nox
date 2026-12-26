import { useSyncExternalStore } from "react";
import type { Layer } from "../../../../tooling/catalog";
import {
  corners,
  cornersOf,
  joinCorners,
  type Corner,
} from "../state/shorthand";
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
import { clearPreview, cssOf, measure, previewStyle } from "./preview";

/*
 * The rule of a style sheet that rounds an element. The handles change it there, as the section
 * Style sheet does, instead of on the element.
 */
type Declared = { name: string; value: string };
export type RadiusRule = {
  /** The style sheet on the edit server. */
  document: string;
  className: string;
  /** What the rule says about the corners, in its order. */
  declared: readonly Declared[];
};

const WHOLE = "border-radius";
const kebab: Record<Corner, string> = {
  TopLeft: "border-top-left-radius",
  TopRight: "border-top-right-radius",
  BottomRight: "border-bottom-right-radius",
  BottomLeft: "border-bottom-left-radius",
};
const names: ReadonlySet<string> = new Set([WHOLE, ...Object.values(kebab)]);

type Radius = string | number | undefined;
/** The corners as a rule says them. A later declaration wins. */
export function radiiIn(declared: readonly Declared[]): Radius[] {
  let radii: Radius[] = corners.map(() => undefined);
  for (const { name, value } of declared)
    if (name === WHOLE) radii = cornersOf(value) ?? corners.map(() => value);
    else
      radii = radii.map((r, i) =>
        kebab[corners[i]] === name ? (cornersOf(value)?.[0] ?? value) : r,
      );
  return radii;
}
/** Whether a corner looks as a rule says. Undefined if only the app knows what the rule means. */
function matches(said: Radius, shown: string) {
  if (said === undefined) return parseFloat(shown) === 0;
  if (said === shown) return true;
  const px = measure(said, "radius");
  if (px !== undefined)
    return shown.endsWith("px") && Math.abs(px - parseFloat(shown)) < 0.5;
  return /%$/.test(String(said)) ? false : undefined;
}

/** The rule that a handle changes now, or changed a moment ago. */
let handled: RadiusRule | undefined;
/** Call it when a handle is taken, so that it stays with its rule. */
export const holdRule = (rule: RadiusRule | undefined) => void (handled = rule);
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
 * The rule that an element has its radius from, given how it looks. None if it comes from
 * something that cannot be edited, such as a rule for a width. "unknown" until that can be told.
 */
export function useRadiusRule(
  layer: Layer,
  shown: readonly string[] | undefined,
): RadiusRule | "unknown" | undefined {
  const classes = useSheetClasses(layer);
  const opened = useSheets([...new Set((classes ?? []).map((c) => c.path))]);
  const files = useSheetFiles(
    (classes ?? []).map((c) => opened[c.path]?.document ?? ""),
  );
  const waits = useSyncExternalStore(watch, () => saving);
  if (!classes || waits) return "unknown";
  if (classes.some((c, i) => !files[i] && !opened[c.path]?.reason))
    return "unknown";
  if (!shown) return;
  const found = classes.flatMap(({ name }, i) =>
    (files[i] ? rulesOf(files[i], name) : []).flatMap((rule) => {
      const fields = rule.fields.filter((f) => names.has(f.name));
      if (!fields.length) return [];
      const declared = fields.map((f) => ({
        name: f.name,
        value: String(f.value),
      }));
      const fits = radiiIn(declared).map((r, at) => matches(r, shown[at]));
      return [
        {
          rule: { document: files[i]!.document, className: name, declared },
          locked: !!rule.locked || fields.some((f) => f.locked),
          fits: fits.every(Boolean),
          differs: fits.includes(false),
        },
      ];
    }),
  );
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

/** What a rule says instead when one corner or all of them get another radius. */
export function withRadius(
  { declared }: Pick<RadiusRule, "declared">,
  value: string | number,
  corner?: Corner,
): Record<string, Value | undefined> {
  const said = declared.map((d) => d.name);
  // The edit server gives a number its unit.
  const css = (value: string | number) =>
    typeof value === "number" ? value : cssOf(value, "radius");
  const written = css(value);
  if (!corner)
    return {
      ...Object.fromEntries(
        said.filter((n) => n !== WHOLE).map((n) => [n, undefined]),
      ),
      [WHOLE]: written,
    };
  const whole = said.lastIndexOf(WHOLE);
  if (whole < 0 || said.lastIndexOf(kebab[corner]) > whole)
    return { [kebab[corner]]: written };
  const all = cornersOf(declared[whole].value);
  if (!all) return { [WHOLE]: written };
  all[corners.indexOf(corner)] = value;
  return { [WHOLE]: css(joinCorners(all)) };
}

/** Draws a change of a rule on the element, until the style sheet has it. */
export function showRadius(
  id: string,
  rule: RadiusRule,
  values: Record<string, Value | undefined>,
) {
  const now = new Map(rule.declared.map((d) => [d.name, d.value as Value]));
  for (const [name, value] of Object.entries(values)) {
    now.delete(name);
    if (value !== undefined) now.set(name, value);
  }
  const all = radiiIn(
    [...now].map(([name, value]) => ({
      name,
      value: typeof value === "number" ? `${value}px` : String(value),
    })),
  ).map((r) => r ?? 0) as [Value, Value, Value, Value];
  const radius = joinCorners(all as Parameters<typeof joinCorners>[0]);
  previewStyle(id, { borderRadius: cssOf(radius, "radius") });
}
/** Saves it, after asking if other elements have the class. */
export async function saveRadius(
  rule: RadiusRule,
  values: Record<string, Value | undefined>,
) {
  const { document, className, declared } = rule;
  const was = Object.fromEntries(declared.map((d) => [d.name, d.value]));
  setSaving(true);
  const saved = await agreeTo(document, className)
    .then((yes) => yes && setDeclarations(document, className, values, was))
    .finally(() => setSaving(false));
  if (saved) setTimeout(clearPreview, RELOAD_MS);
  else clearPreview();
  setTimeout(() => handled === rule && holdRule(undefined), SETTLED_MS);
}
