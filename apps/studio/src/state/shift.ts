import type { Layer, NodeCommand } from "../../../../tooling/catalog";
import { openModel } from "./shared";
import { shiftCommands } from "./arrange";
import {
  areLoose,
  beforeUndo,
  getSession,
  nameIn,
  rollback,
  run,
} from "./store";
import { indexOf, siblingsOf } from "./tree";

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
function commandsFor(
  layers: readonly Layer[],
  ids: readonly string[],
  by: number,
): NodeCommand[] {
  const layer = layers[indexOf(layers, ids[0])];
  if (ids.length > 1 || !layer) return shiftCommands(layers, ids, by);
  const siblings = siblingsOf(layers, layer.id);
  const group = siblings.filter(
    (l) => l.reorderGroup && l.reorderGroup === layer.reorderGroup,
  );
  const to = group[group.indexOf(layer) + by];
  if (to) return [{ type: "move", id: layer.id, to: to.id }];
  // Comments and code between siblings split them into groups, which a drag also crosses.
  if (layer.index !== undefined) return shiftCommands(layers, ids, by);
  if (siblings.length > 1) areLoose(ids);
  return [];
}
