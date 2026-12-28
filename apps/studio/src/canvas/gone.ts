import type { LayerChange } from "../state/compare";
import { getState, layerById, type Rect } from "../state/store";
import { holderIn } from "./dom";
import { lineBefore } from "./edits";
import type { FrameNode } from "./mirror";

/** The place that a removed layer had in a container, as a line between those still there. */
export function lineOfGone(
  { node: id, index = Infinity }: LayerChange,
  /** One of the elements of the container. */
  node: FrameNode,
): Rect | undefined {
  const parent = layerById(getState(), id);
  return parent && lineBefore(parent, holderIn(node), index);
}
