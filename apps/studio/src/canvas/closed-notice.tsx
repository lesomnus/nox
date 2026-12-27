import { Button } from "@lesomnus/nox";
import { closable, isExpanded } from "../frame/protocol";
import { toggleShown } from "../state/actions";
import { layerById, nameOfLayer, useStudio } from "../state/store";
import { pathTo } from "../state/tree";
import { nodesOf, useGeometry } from "./dom";

const places: Record<string, string> = {
  Dialog: "a closed dialog",
  Drawer: "a closed drawer",
  CommentThread: "a collapsed thread",
};

/** Says where the selected layer is when the canvas has nothing to show of it. */
export function ClosedNotice() {
  useGeometry();
  const design = useStudio((s) => s.mode === "design");
  const layer = useStudio((s) => layerById(s, s.selected));
  const layers = useStudio((s) => s.model.layers);
  const opened = useStudio((s) => s.opened.ids);
  if (!design || !layer || nodesOf(layer.id).length) return null;
  const closed = pathTo(layers, layer.id)
    .slice(0, -1)
    .filter(
      (l) =>
        closable.includes(l.name) && !isExpanded(l) && !opened.includes(l.id),
    );
  const place = places[closed.at(-1)?.name ?? ""];
  if (!place) return null;
  return (
    <div className="away-notice" role="status" aria-label="Not on the canvas">
      <div>
        <p>
          {nameOfLayer(layer)} is inside {place}.
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => closed.forEach((l) => toggleShown(l.id))}
        >
          Show while designing
        </Button>
      </div>
    </div>
  );
}
