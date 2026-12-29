import type {
  Layer,
  NodeCommand,
  Property,
  Scalar,
} from "../../../../tooling/catalog";
import { themeTokens } from "../../../../src/primitives/tokens";
import { widthAt } from "../canvas/conditional";
import { appInfo } from "./app";
import { classIn, styleOf, type Note } from "./conditional";
import { classesOf, sourceName, utilitiesFor } from "./html";
import { queryOf, queryWords, ruleFor, whenOf } from "./queries";
import { partName, responsiveFields, rulesOf, splitName } from "./parts";
import {
  agreeTo,
  besideFor,
  canHold,
  setDeclarations,
  useSheetFiles,
  useSheets,
  whenSheetFree,
  type SheetClass,
  type SheetFile,
} from "./sheets";
import {
  getState,
  isReviewing,
  runChoice,
  setProps,
  type Value,
} from "./store";
import { utilityProps, variantChange } from "./tailwind";
import type { ClassChange } from "../source/classes";

/*
 * Moves a value of an element to where a rule for a width or a state still wins over it: the rule
 * of its class, a utility, or a rule of Nox for narrow elements.
 */

type Place =
  | {
      to: "sheet";
      file: SheetFile;
      className: string;
      css: Value;
      /** The media query of the rule, if it is not the one for every width. */
      query?: string;
      /** It is not there yet. */
      fresh?: boolean;
    }
  | { to: "utility"; change?: ClassChange }
  | { to: "below"; width: number }
  | { reason: string };

/** The style sheets with the rules, once the edit server has them. */
export function usePlaces(
  notes: readonly Note[],
  classes: readonly SheetClass[],
) {
  const paths = [
    ...new Set(notes.flatMap((n) => classIn(n.rule, classes)?.path ?? [])),
  ];
  const opened = useSheets(paths);
  const files = useSheetFiles(paths.map((p) => opened[p]?.document ?? ""));
  return files.filter((f) => f !== undefined);
}

/** The value in CSS. Not every one of a property of Nox has a word there. */
export function cssFor(
  style: string,
  { value, tokens }: Property,
): Value | undefined {
  if (typeof value === "boolean" || value === undefined)
    return style === "flexWrap" && value !== undefined
      ? value
        ? "wrap"
        : "nowrap"
      : undefined;
  if (typeof value === "number") return value;
  if (/^(fill|hug)$/.test(value)) return;
  const names: Readonly<Record<string, string>> = tokens
    ? themeTokens[tokens]
    : {};
  if (!Object.hasOwn(names, value)) return value;
  return /^border(Top|Right|Bottom|Left)?$/.test(style)
    ? `1px solid ${names[value]}`
    : names[value];
}
export const kebab = (name: string) =>
  name === "paddingX"
    ? "padding-inline"
    : name === "paddingY"
      ? "padding-block"
      : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The rule of a note in the style sheets that are open, if it can be changed there. */
export function ruleOfNote(
  { rule }: Note,
  classes: readonly SheetClass[],
  files: readonly SheetFile[],
) {
  const own = classIn(rule, classes);
  const file = files.find((f) => f.path === own?.path);
  if (!own || !file) return;
  for (const { name } of file.rules) {
    const found = name.startsWith("@") && ruleFor(file.rules, own.name, name);
    if (found && JSON.stringify(whenOf(name)) === JSON.stringify(rule.when))
      return { file, rule: found, className: own.name };
  }
}

/** Where a value can go to count only where the rule of a note does, in its place. */
export function placeInside(
  layer: Layer,
  field: Property,
  note: Note,
  classes: readonly SheetClass[],
  files: readonly SheetFile[],
): Place {
  const style = styleOf(layer, field.name);
  const cannot = (why: string): Place => ({
    reason: `${why} The assistant can change the code.`,
  });
  if (!style || field.name.includes(":"))
    return cannot("Studio can only move the whole value.");
  const css = cssFor(style, field);
  const own = ruleOfNote(note, classes, files);
  if (own && css !== undefined) {
    const { file, rule, className } = own;
    const query = queryOf(file.rules, rule);
    return { to: "sheet", file, className, css, query };
  }
  const { utilities } = appInfo();
  const change =
    utilities && css !== undefined && classesOf(layer)?.includes(note.rule.by)
      ? variantChange(note.rule.by, style, css, utilities)
      : undefined;
  if (change) return { to: "utility", change };
  return cannot(
    css === undefined
      ? `${String(field.value)} is no value for a style sheet.`
      : `Studio cannot change what ${note.by} says there.`,
  );
}

/** Where a value can go, so that these rules count again. */
export function placeFor(
  layer: Layer,
  field: Property,
  notes: readonly Note[],
  classes: readonly SheetClass[],
  files: readonly SheetFile[],
): Place {
  const style = styleOf(layer, field.name);
  const cannot = (why: string): Place => ({
    reason: `${why} The assistant can change the code.`,
  });
  if (!style || field.name.includes(":"))
    return cannot("Studio can only move the whole value.");
  const own = notes.map((n) => classIn(n.rule, classes));
  const [first] = own;
  /** Why the rule of the class cannot have it, if that is where it belongs. */
  let why = "";
  if (
    first &&
    own.every((c) => c?.path === first.path && c.name === first.name)
  ) {
    const file = files.find((f) => f.path === first.path);
    const rule = file && ruleFor(file.rules, first.name);
    const css = cssFor(style, field);
    const canGo = file && canHold(file, first.name);
    if (canGo && css !== undefined)
      return { to: "sheet", file, className: first.name, css, fresh: !rule };
    why = canGo
      ? `${String(field.value)} is no value for a style sheet.`
      : `.${first.name} has no rule for every width in ${first.path} that Studio can change.`;
  }
  if (
    appInfo().utilities &&
    utilityProps.has(style) &&
    classesOf(layer) &&
    sourceName(layer, field.name).startsWith("style/")
  )
    return { to: "utility" };
  const rules = layer.fields.find((f) => f.kind === "breakpoints");
  if (
    rules &&
    !rules.locked &&
    Object.hasOwn(responsiveFields(rules), field.name)
  ) {
    const widths = notes.map(({ rule: { when } }) =>
      when.length === 1 &&
      when[0].is === "width" &&
      when[0].than === ">=" &&
      !when[0].of
        ? when[0].width
        : NaN,
    );
    if (!why && /^(padding|border|gutter)/.test(field.name))
      return cannot(
        `A rule of ${layer.name} measures the element without its padding, so it cannot change the ${style.startsWith("padding") ? "padding" : "border"} at a width of the page.`,
      );
    if (
      !/^(padding|border|gutter)/.test(field.name) &&
      widths.every((w) => !Number.isNaN(w))
    )
      return { to: "below", width: Math.min(...widths) };
  }
  if (why) return cannot(why);
  if (appInfo().tailwind)
    return cannot(
      "Studio writes styles in this app, not classes, and a style counts everywhere.",
    );
  return cannot("Nothing that Studio can write here gives way to that rule.");
}

/** Moves it. Tells why that did not work, unless somebody was told already. */
export async function moveValue(
  layer: Layer,
  field: Property,
  place: Exclude<Place, { reason: string }>,
): Promise<string | undefined> {
  const { id } = layer;
  const { name } = field;
  const { name: base, path } = splitName(sourceName(layer, name));
  const unset: NodeCommand = {
    ...{ type: "unset", id, name: base },
    ...(path.length && { path }),
  };
  const { revision } = getState().model;
  if (place.to === "utility") {
    const changes = place.change
      ? [place.change]
      : utilitiesFor(layer, { [name]: field.value as Value });
    await runChoice([
      unset,
      ...changes.map((c): NodeCommand => ({ type: "class", id, ...c })),
    ]);
    return;
  }
  if (place.to === "sheet") {
    const { file, className, css, query, fresh } = place;
    const property = kebab(styleOf(layer, name)!);
    const rule = fresh ? undefined : ruleFor(file.rules, className, query)!;
    // They would win over the one for all of them.
    const parts = (rule?.fields ?? []).filter((f) =>
      f.name.startsWith(`${property}-`),
    );
    const values = {
      ...Object.fromEntries(parts.map((f) => [f.name, undefined])),
      [property]: css,
    };
    if (!(await agreeTo(file.document, className))) return;
    // A draft has the screen only, so the sheet is a step of its own then.
    if (isReviewing(getState()) && !fresh) {
      if (
        await setDeclarations(
          file.document,
          className,
          values,
          undefined,
          query,
        )
      )
        await setProps(id, { [name]: undefined }, revision);
      return;
    }
    await whenSheetFree(file.document);
    const words = query ? `only ${queryWords(query)}` : "in its class";
    await runChoice([unset], {
      at: revision,
      summary: `Let ${property} of .${className} count ${words}`,
      beside: besideFor(file.document, className, values, query),
    });
    return;
  }
  const width = await widthAt(id, place.width).catch(() => undefined);
  if (getState().model.revision !== revision) return;
  if (width === undefined)
    return `This element is not wider on a wider page, so a rule of ${layer.name} cannot tell ${place.width}px. The assistant can change the code.`;
  const rule = rulesOf(layer).find((r) => r.width === width);
  const value = field.value as Scalar;
  await runChoice([
    unset,
    rule
      ? {
          ...{ type: "set", id, name: "below", value },
          path: splitName(partName("below", rule.index, name)).path,
        }
      : {
          ...{ type: "list", id, name: "below", op: "insert" },
          value: { width, [name]: value },
        },
  ]);
}
