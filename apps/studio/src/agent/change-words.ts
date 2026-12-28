import type { Layer } from "../../../../tooling/catalog";
import { isRetagged, type LayerChange } from "../state/compare";
import { nameOfLayer } from "../state/store";
import { textNear } from "../state/tidy";

const words = {
  added: "Added",
  wrapped: "Wrapped in",
  changed: "Changed",
  moved: "Moved",
  removed: "Removed",
};
export const layerOf = ({ after, before }: LayerChange) => (after ?? before)!;
/** What a mark and its card call a change of a layer. */
export const titleOfLayer = (change: LayerChange) =>
  `${words[change.kind]}${isRetagged(change) ? " to" : ""} ${nameOfLayer(layerOf(change))}`;

export type ChangeWords = {
  kind: "added" | "modified" | "removed";
  text: string;
};
const cut = (text: string) =>
  text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text;
/** The changes of a file as its marks have them, each with the text that tells its layer. */
export const wordsOf = (
  changes: readonly LayerChange[],
  before: readonly Layer[],
  after: readonly Layer[],
): ChangeWords[] =>
  changes.map((change) => {
    const { kind } = change;
    const { id } = layerOf(change);
    const near = textNear(change.after ? after : before, id);
    const text = near.startsWith("around “") || !near ? near : `“${cut(near)}”`;
    return {
      kind:
        kind === "removed"
          ? "removed"
          : kind === "added" || kind === "wrapped"
            ? "added"
            : "modified",
      text: [titleOfLayer(change), text].filter(Boolean).join(" "),
    };
  });
