import type { Layer, NodeCommand } from "../../../../tooling/catalog";
import { isContent } from "./runs";
import { openModel } from "./shared";
import { moveCommands, shiftCommands, textPlaces } from "./arrange";
import {
  areLoose,
  beforeUndo,
  getSession,
  nameIn,
  nameOfLayer,
  notify,
  rollback,
  run,
} from "./store";
import { indexOf, parentOf, siblingsOf } from "./tree";

type Shift = { ids: readonly string[]; revision: string; by: number };
/** Presses that wait for the move before them. Those of the same layers become one move. */
let waiting: Shift[] = [];
let working: Promise<void> | undefined;
beforeUndo(() => working);

const named = ({ ids, revision }: Shift, to: string) =>
  ids.map((id) => nameIn(id, revision, to));

/** Move siblings some places towards the start or the end. Every call counts, however fast. */
export function shift(ids: readonly string[], revision: string, by: number) {
  const last = waiting.at(-1);
  if (last && named(last, revision).join() === ids.join()) last.by += by;
  else waiting.push({ ids, revision, by });
  working ??= drain().finally(() => (working = undefined));
}
async function drain() {
  while (waiting.length) {
    // Until then the positions are those of a drag that was cancelled.
    await rollback();
    const next = waiting.shift()!;
    // The newest version, which the canvas may not show yet.
    const { model } = getSession().getState();
    const ids = named(next, model.revision);
    if (!next.by || ids.includes("")) continue;
    const commands = commandsFor(openModel(model).layers, ids, next.by);
    if (!commands.length) continue;
    const summary = ids.length > 1 ? `Move ${ids.length} layers` : undefined;
    if (await run(commands, { at: model.revision, summary })) continue;
    waiting = [];
  }
}
/** Tells that nothing moves because there is nothing further on. */
function sayEnd(layers: readonly Layer[], ids: readonly string[], by: number) {
  const siblings = siblingsOf(layers, ids[0]);
  const parent = parentOf(layers, ids[0]);
  const end = siblings.at(by < 0 ? 0 : -1);
  if (!parent || !end || !ids.includes(end.id)) return;
  notify(
    `${nameOfLayer(end)} is already the ${by < 0 ? "first" : "last"} in ${nameOfLayer(parent)}.`,
  );
}
function commandsFor(
  layers: readonly Layer[],
  ids: readonly string[],
  by: number,
): NodeCommand[] {
  const layer = layers[indexOf(layers, ids[0])];
  if (ids.length > 1 || !layer) {
    const commands = shiftCommands(layers, ids, by);
    if (!commands.length && layer) sayEnd(layers, ids, by);
    return commands;
  }
  const siblings = siblingsOf(layers, layer.id);
  const parent = parentOf(layers, layer.id);
  const texts = parent ? textPlaces(layers, parent) : [];
  if (parent && texts.length && layer.index !== undefined) {
    // A space of its own, as in `{" "}`, is no step.
    const stops = [...texts, ...siblings.flatMap((l) => l.index ?? [])];
    stops.sort((a, b) => a - b);
    const to =
      stops[stops.indexOf(layer.index) + by] ?? stops.at(by < 0 ? 0 : -1)!;
    if (to === layer.index) sayEnd(layers, ids, by);
    const index = to > layer.index ? to + 1 : to;
    return moveCommands(layers, ids, { parent: parent.id, index });
  }
  const group = siblings.filter(
    (l) => l.reorderGroup && l.reorderGroup === layer.reorderGroup,
  );
  const to = group[group.indexOf(layer) + by];
  if (to) return [{ type: "move", id: layer.id, to: to.id }];
  const alone = () =>
    parent &&
    notify(
      parent.fields.some((f) => isContent(f.name) && f.locked)
        ? `Code in ${nameOfLayer(parent)} is next to ${nameOfLayer(layer)}. Change their order in the source.`
        : `${nameOfLayer(layer)} is alone in ${nameOfLayer(parent)}, so there is nothing to change places with.`,
    );
  // Comments and code between siblings split them into groups, which a drag also crosses.
  if (layer.index !== undefined) {
    const commands = shiftCommands(layers, ids, by);
    if (!commands.length && siblings.length === 1) alone();
    else if (!commands.length) sayEnd(layers, ids, by);
    return commands;
  }
  if (siblings.length > 1) areLoose(ids);
  else alone();
  return [];
}
