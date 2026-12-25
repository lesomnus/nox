import { insertAtSelection, insertTarget } from "../canvas/edits";
import { Glyph } from "../icons";
import {
  insert,
  layerById,
  layersOf,
  setState,
  useStudio,
} from "../state/store";
import { pathTo } from "../state/tree";
import { fits } from "../state/nesting";
import { search } from "./components";
import { Finder } from "./finder";

/** Add a component next to the selection, or at a place chosen on the canvas. */
export function QuickInsert() {
  const open = useStudio((s) => s.dialog === "insert");
  const layers = useStudio(layersOf);
  const at = useStudio((s) => s.insertAt);
  const target = useStudio((s) =>
    s.insertAt ? layerById(s, s.insertAt.parent) : insertTarget(),
  );
  // Offer what fits the selection or one of the containers around it.
  const around = target ? (at ? [target] : pathTo(layers, target.id)) : [];
  return (
    <Finder
      open={open}
      title={target ? `Insert into ${target.name}` : "Insert component"}
      label="Find a component"
      list="Components"
      placeholder="Row, text, button…"
      empty="No match here."
      onClose={() => setState({ dialog: undefined, insertAt: undefined })}
      find={(query) =>
        search(query)
          .filter(({ name }) => around.some((l) => fits(layers, l, name)))
          .map(({ name, label, component, description }) => ({
            key: name,
            label,
            icon: <Glyph name={name} />,
            detail: description ?? (label === component ? "" : component),
            run: () =>
              at ? insert(at.parent, name, at.index) : insertAtSelection(name),
          }))
      }
    />
  );
}
