import type { Layer, Model } from "../../../../tooling/catalog";
import { untidyIn, useUntidy } from "../canvas/untidy";
import type { TidyItem, TidyList } from "../client/chat";
import {
  isExact,
  isOpen,
  lookText,
  plain,
  textNear,
  titles,
  type Finding,
  type FindingKind,
} from "../state/tidy";
import type { Suggestion } from "./suggestions";

/*
 * A request to tidy up is an ordinary message. What is untidy goes with it, as it is at the moment
 * when it is sent, so that one that waited or is sent again is about the present version.
 */

const whole = "this screen";
/** The words of the request about so many selected layers. `rest` leaves out what is exact. */
export const tidyPrompt = (selected: number, rest = false) =>
  `Tidy ${rest ? "the rest of " : ""}${selected > 1 ? "these" : selected ? "this" : whole}`;
/**
 * The words about what Studio has no answer for: everything of a kind, or a single finding with its
 * layers selected.
 */
export const openPrompt = (
  selected: number,
  kind: FindingKind,
  finding?: Finding,
) => {
  const name = finding && plain(finding.property);
  return `${tidyPrompt(selected)}: ${titles[kind]}${name ? ` · ${name}` : ""}`;
};
const kindOf = (title: string) =>
  (Object.keys(titles) as FindingKind[]).find(
    (kind) => titles[kind].toLowerCase() === title.toLowerCase(),
  );
/** What a message asks to tidy up, or nothing if it is about something else. */
export function asksToTidy(prompt: string) {
  const [, rest, about, title, property] =
    /^tidy (?:up )?(the rest of )?(this screen|this|these)(?:: ([^·]+?)(?: · (.+))?)?[.!]?$/i.exec(
      prompt.trim(),
    ) ?? [];
  const kind = title ? kindOf(title) : undefined;
  if (!about || (title && !kind)) return;
  return {
    ...{ rest: !!rest, all: about.toLowerCase() === whole },
    ...(kind && { kind }),
    ...(property && { property }),
  };
}

const ITEMS_MAX = 100;
const cut = (text: string) =>
  text.length > 300 ? `${text.slice(0, 299)}…` : text;
function itemOf(finding: Finding, layers: readonly Layer[]): TidyItem {
  const { kind, property, has, to, worth, look, note, choices, commands } =
    finding;
  const named = finding.layers.slice(0, 50).map((id) => {
    const layer = layers.find((l) => l.id === id);
    const text = textNear(layers, id);
    return `${id} ${layer?.name ?? ""}${text && ` ${/^around “/.test(text) ? text.slice(0, 60) : `“${text.slice(0, 60)}”`}`}`;
  });
  const by = lookText(finding);
  return {
    ...{ kind, layers: named, property, has: cut(has) },
    ...(to && { to: cut(to) }),
    ...(worth && { worth }),
    look:
      look === "same"
        ? "exact"
        : "check" in look && !choices
          ? "unsure"
          : "changes",
    ...(by && { by }),
    ...(note && { note }),
    ...(choices && {
      choices: choices.map(({ to, worth, px, commands }) => ({
        ...{ to, worth, commands },
        by: lookText({ look: { px } }),
      })),
    }),
    commands,
  };
}
/** What goes with a message about these layers of a version, if it asks to tidy up. */
export function tidyFor(
  prompt: string,
  model: Pick<Model, "file" | "layers" | "components">,
  source: string,
  selection: readonly string[],
): TidyList | undefined {
  const asked = asksToTidy(prompt);
  if (!asked) return;
  const all = untidyIn(model, source, asked.all ? [] : selection).filter(
    (f) =>
      (!asked.rest || !isExact(f)) &&
      (!asked.kind || (f.kind === asked.kind && isOpen(f))) &&
      (!asked.property || plain(f.property) === asked.property),
  );
  const items = all.slice(0, ITEMS_MAX).map((f) => itemOf(f, model.layers));
  return { items, more: all.length - items.length };
}

/** Offers it where there is something to tidy up. */
export function useTidySuggestion(selection: readonly string[]): Suggestion[] {
  const { length } = useUntidy(selection);
  return length ? [{ text: tidyPrompt(selection.length), glyph: "tidy" }] : [];
}
