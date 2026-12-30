import type { Layer } from "../../../../tooling/catalog";
import type { Conditional } from "../frame/protocol";
import {
  inWords,
  nameIn,
  notesFor,
  readConditional,
} from "../state/conditional";
import { frameWidths } from "../state/queries";
import { appInfo } from "../state/app";
import { classesOfTag } from "../state/sheets";
import { getState, layerById } from "../state/store";
import { until, withSpare } from "./capture";
import type { FrameNode } from "./mirror";
import { contentWidth, dom, nodeOf, useMeasured } from "./dom";
import { spareAt } from "./spare";

/** The rules under a condition that a layer has on the canvas, as a text that only changes with them. */
export const useConditional = (id: string, instance: number) =>
  useMeasured(() => {
    // Several layers have rules of their own each.
    const found = id.includes(",")
      ? undefined
      : nodeOf(id, instance)?.look.paint?.conditional;
    return found?.length ? textOf(found) : "";
  });
const texts = new WeakMap<object, string>();
function textOf(found: readonly Conditional[]) {
  let text = texts.get(found);
  if (text === undefined) texts.set(found, (text = JSON.stringify(found)));
  return text;
}
export const conditionalFrom = (text: string) =>
  text ? readConditional(JSON.parse(text)) : [];

/** The rules of a layer if the frame shows this version. */
export function conditionalOf(id: string, revision: string) {
  const mirror = dom.link?.mirror;
  if (mirror?.revision !== revision) return [];
  return readConditional(mirror.copies(id)[0]?.look.paint?.conditional);
}
/** What they say about a field, with the names that the classes have in the source. */
export function conditionalNotes(
  layer: Layer,
  name: string,
  revision: string,
  source: string,
  file: string,
) {
  const rules = conditionalOf(layer.id, revision);
  if (!rules.length) return [];
  const classes = classesOfTag(layer.opening, source, file);
  return notesFor(rules, layer, [name], (rule) => nameIn(rule, classes));
}

/** What hides an element or something around it, in words, or undefined if nothing does. */
export function hiddenBy(node: FrameNode) {
  let at: FrameNode | undefined = node;
  while (at && at.look.display !== "none") at = at.parent;
  if (!at) return;
  const rule = readConditional(at.look.paint?.conditional)
    .filter((r) => r.applies && r.styles.display && !r.beaten?.length)
    .at(-1);
  if (rule?.styles.display !== "none")
    return at === node ? "Hidden" : "Hidden with what is around it";
  const state = getState();
  const layer = at.id ? layerById(state, at.id) : undefined;
  const { source, model } = state;
  const name = nameIn(
    rule,
    layer ? classesOfTag(layer.opening, source, model.file) : [],
  );
  const dot =
    rule.isClass && !name.startsWith(".") && !appInfo().tailwind ? "." : "";
  const isWidth = rule.when.every((c) => c.is === "width" && !c.of);
  return `Hidden ${isWidth ? "at this width" : "now"} by ${dot}${name}, ${inWords(rule.when)}`;
}

/** How wide the content of each copy of a layer is on a page of some width. */
async function contentAt(id: string, page: number, revision: string) {
  const nodesNow = () => {
    const { mirror, drawn } = spareAt(page);
    const { snapshot } = mirror ?? {};
    return drawn &&
      snapshot?.revision === revision &&
      snapshot.rendered &&
      Math.abs(snapshot.width - page) < 1
      ? mirror!.copies(id)
      : [];
  };
  await until(() => nodesNow().length > 0, "The screen could not be measured.");
  await spareAt(page).measure();
  return nodesNow().map(contentWidth);
}
/** How wide a layer is on the widest page that a frame can show. */
export const widestOf = (id: string) =>
  withSpare(async () => {
    const { revision } = getState().model;
    return Math.max(...(await contentAt(id, frameWidths.max, revision)));
  });
/**
 * How wide the content of a layer is once the page is as wide as `width`, if it is narrower on
 * every page below that. A rule of Nox is about this width, and a media query about the page.
 */
export const widthAt = (id: string, width: number) =>
  withSpare(async () => {
    const { revision } = getState().model;
    const [at] = await contentAt(id, width, revision);
    const [before] = await contentAt(id, width - 1, revision);
    if (!at || !before || before >= at) return;
    return Math.floor(at) > before ? Math.floor(at) : Number(at.toFixed(2));
  });
