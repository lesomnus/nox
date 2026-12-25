import { insertAtSelection, insertTarget } from "../canvas/edits";
import { Glyph } from "../icons";
import {
  layerById,
  layersOf,
  nameOfLayer,
  setState,
  useStudio,
} from "../state/store";
import { pathTo } from "../state/tree";
import { fits, fitsRoot, homeless, refusal } from "../state/nesting";
import { insertShown } from "../state/overlays";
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
      title={
        target
          ? `Insert into ${nameOfLayer(target)}${at?.slot ? `, ${at.slot}` : ""}`
          : "Insert component"
      }
      label="Find a component"
      list="Components"
      placeholder="Row, text, button…"
      empty="No match here."
      onClose={() => setState({ dialog: undefined, insertAt: undefined })}
      find={(query) =>
        search(query)
          .map((item) => ({
            ...item,
            fits:
              (!at?.slot && fitsRoot(layers, item.name)) ||
              around.some((l) => fits(layers, l, item.name, at?.slot)),
          }))
          // Somebody who looks for one by name should learn why it cannot be here.
          .filter((item) => item.fits || query.trim())
          .sort((a, b) => Number(b.fits) - Number(a.fits))
          .map(({ name, label, component, description, fits }) => ({
            key: name,
            label,
            icon: <Glyph name={name} />,
            detail: description ?? (label === component ? "" : component),
            ...(!fits && {
              problem:
                (at?.slot
                  ? refusal(layers, target!, name, at.slot)
                  : homeless(layers, name)) ??
                `${target ? nameOfLayer(target) : "This place"} cannot hold ${component}.`,
            }),
            run: () =>
              at
                ? insertShown(at.parent, name, at.index, at.slot)
                : insertAtSelection(name),
          }))
      }
    />
  );
}
