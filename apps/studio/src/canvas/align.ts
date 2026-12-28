import type { Layer, Value as AnyValue } from "../../../../tooling/catalog";
import {
  nameOfAlign,
  planAlign,
  type Alignment,
  type Shown,
} from "../state/align";
import { isHiddenLayer } from "../state/aside";
import {
  consented,
  getState,
  notify,
  potentialLayers,
  setEach,
  summaryOf,
} from "../state/store";
import { holderIn, nodeOf } from "./dom";
import { flowAxis, flowChildren, spacingRegions } from "./spacing";

/** What the canvas shows of a container, or nothing while it is between two versions. */
function shownOf(parent: Layer): Shown | undefined {
  const own = nodeOf(parent.id);
  if (!own) return;
  const node = holderIn(own);
  const { display, direction, columnGap, rowGap } = node.look;
  const sideways = flowAxis(node) === "x";
  const size = sideways ? "width" : "height";
  const { padding } = spacingRegions(node);
  const taken = padding
    .filter(({ side }) => (side === "left" || side === "right") === sideways)
    .reduce((sum, { rect }) => sum + rect[size], 0);
  const { border } = node.look;
  const lines = sideways
    ? border.left + border.right
    : border.top + border.bottom;
  const rects = flowChildren(node).map(({ rect }) => rect[size]);
  const used =
    rects.reduce((sum, length) => sum + length, 0) +
    Math.max(0, rects.length - 1) * (sideways ? columnGap : rowGap);
  const room = node.box[size] - lines - taken - used;
  return { display, direction, room };
}

/** Aligns the selection in its container, or says why the container cannot do that. */
export async function align(alignment: Alignment) {
  const plan = (ids: readonly string[]) =>
    planAlign(potentialLayers(), ids, alignment, shownOf, isHiddenLayer);
  const { selection } = getState();
  if (!selection.length) return;
  const first = plan(selection);
  if ("reason" in first) return notify(first.reason);
  const said = summaryOf(nameOfAlign(alignment), selection);
  // Those that change, and not the selection, may be on the screen more than once.
  const ids = first.set.map(([id]) => id);
  await consented(ids, false, said, async (now) => {
    const names = new Map(ids.map((id, i) => [id, now[i]]));
    const saved = await setEach(
      first.set.map(([id, values]) => [
        names.get(id) ?? id,
        values as Record<string, AnyValue>,
      ]),
      getState().model.revision,
    );
    if (saved && first.note) notify(first.note);
    return saved;
  });
}
