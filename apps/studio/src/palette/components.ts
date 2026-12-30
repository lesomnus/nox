import {
  categories,
  insertable,
  palette,
  synonyms,
  tagWords,
  words,
  type Layer,
} from "../../../../tooling/catalog";
import { appInfo, appProject, usesNox } from "../state/app";
import { restOfFile } from "../state/circle";
import { fits, isInline } from "../state/nesting";

export type Item = {
  /** What an `insert` command calls it. */
  name: string;
  label: string;
  component: string;
  category: string;
  description?: string;
  words: string;
  /** Why it cannot be inserted anywhere. */
  problem?: string;
};
const catalogItems = () =>
  [...palette]
    .sort(
      (a, b) => categories.indexOf(a.category) - categories.indexOf(b.category),
    )
    .map((item): Item => {
      const plain = !item.id.startsWith("nox.preset.");
      return {
        ...item,
        name: plain ? item.component : item.id,
        words: `${plain ? "" : item.component} ${words[plain ? item.component : item.id] ?? ""}`,
      };
    });
/** The plain elements of HTML. */
const htmlItems = () =>
  insertable.map(
    (tag): Item => ({
      name: tag,
      label: `<${tag}>`,
      component: tag,
      category: "HTML",
      words: `${/^h\d$/.test(tag) ? "heading title" : (tagWords[tag] ?? "")} element tag`,
    }),
  );
/** What can be inserted comes first in each group. */
const appItems = () =>
  appProject()
    .components.slice()
    .sort((a, b) => Number(!!a.problem) - Number(!!b.problem))
    .flatMap((c): Item[] => {
      if (c.hidden) return [];
      const item = {
        component: c.name,
        category: c.group,
        description: `${c.name} from ${c.modules[0].replace(/^\//, "")}`,
        words: `${c.name} app own`,
        problem: c.problem,
      };
      return [
        { ...item, name: c.id, label: c.label },
        ...(c.presets ?? []).map((p, i) => ({
          ...item,
          name: p.id,
          label: c.presetLabels[i],
          problem: undefined,
        })),
      ];
    });
const catalogNames = new Set(palette.map((item) => item.component as string));
/** Whether an app without Nox would import it for the first time. */
export const isOfNox = ({ name, component, category }: Item) =>
  category !== "HTML" && !name.includes("#") && catalogNames.has(component);
export const NEEDS_NOX =
  "The components below are from @lesomnus/nox, which this app does not import yet. Inserting one adds the import, and the app needs the package and its style sheet.";
/** The same where there is one line for it. */
export const addsNox = (item: Item) =>
  !usesNox() && isOfNox(item) ? "adds @lesomnus/nox to this app" : undefined;
let known: { app: unknown; items: Item[] } | undefined;
/** Everything that can be inserted, what belongs to the app first. Presets have their id as name. */
export const items = () => {
  if (known?.app !== appInfo())
    known = {
      app: appInfo(),
      items: usesNox()
        ? [...appItems(), ...catalogItems(), ...htmlItems()]
        : [...appItems(), ...htmlItems(), ...catalogItems()],
    };
  return known.items;
};
/** Whether a layer takes something new, so that the canvas and the dialogs offer to add to it. */
export const takesAny = (layers: readonly Layer[], layer: Layer) =>
  !!layer.container &&
  !isInline(layer) &&
  items().some(({ name, problem }) => !problem && fits(layers, layer, name));

/** Components of the open file that cannot be inserted, for whoever looks for one by its name. */
export const restItems = (query: string): Item[] =>
  restOfFile()
    .filter(
      ({ name }) =>
        query.trim() && plain(name).startsWith(plain(query.toLowerCase())),
    )
    .map(({ name, problem }) => ({
      name: `${name} of this file`,
      label: name,
      component: name,
      category: "",
      words: "",
      problem,
    }));

const plain = (text: string) => text.toLowerCase().replace(/[\s<>/]/g, "");
export const search = (query: string) => ranked(query).map(({ item }) => item);
/**
 * What the query names, best first: by its whole name, by a common word for it, by the start of a
 * name, by another word, by a mention. After a `<`, the elements of HTML come before all others.
 */
export const ranked = (query: string): { item: Item; rank: number }[] => {
  const isTag = query.trimStart().startsWith("<");
  const parts = query
    .toLowerCase()
    .split(/[\s<>/]+/)
    .filter(Boolean);
  if (!parts.length)
    return items()
      .map((item) => ({
        item,
        rank: isTag && item.category !== "HTML" ? 1 : 0,
      }))
      .sort((a, b) => a.rank - b.rank);
  const all = parts.join(" ");
  const meant = Object.hasOwn(synonyms, all) ? synonyms[all] : [];
  return items()
    .flatMap((item) => {
      const label = item.label.toLowerCase();
      const names = `${label} ${item.component} ${item.words}`.toLowerCase();
      // "TextField" and "text field" are the same to whoever types them.
      const text = `${names} ${item.category} ${label.replaceAll(" ", "")}`;
      const place = meant.indexOf(item.name);
      const isHtml = item.category === "HTML";
      if (
        place < 0 &&
        !parts.every((part) => text.toLowerCase().includes(part))
      )
        return [];
      // An arrangement is not what its component is called.
      const isExact =
        plain(label) === plain(all) ||
        (!item.name.startsWith("nox.preset.") &&
          plain(item.component) === plain(all));
      const rank =
        isTag && isHtml && isExact
          ? -2
          : isTag && isHtml && item.name.startsWith(all)
            ? -1
            : isExact && !isHtml
              ? 0
              : place >= 0
                ? 1 + place / 10
                : isExact
                  ? 2
                  : label.startsWith(all)
                    ? 3
                    : names.split(/\s+/).includes(all)
                      ? 4
                      : 5;
      // What the app would have to install comes last, whatever it is called.
      return [{ item, rank: !usesNox() && isOfNox(item) ? 10 + rank : rank }];
    })
    .sort((a, b) => a.rank - b.rank);
};
