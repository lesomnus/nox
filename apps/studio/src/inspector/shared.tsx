import { useRef } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@lesomnus/nox";
import type { Layer } from "../../../../tooling/catalog";
import { nodesOf, useGeometry } from "../canvas/dom";
import { reveal } from "../canvas/view";
import { showCode } from "../code/reveal";
import { Glyph } from "../icons";
import {
  consentTo,
  getState,
  isLocked,
  layerById,
  layersOf,
  nameOfLayer,
  select,
  settleConsent,
  useStudio,
} from "../state/store";
import { definitionOf, missingConsent, scopeOf, usesOf } from "../state/shared";

/** How often a layer is on the screen, or could be if the app shows none of them now. */
function countOf(layer: Layer) {
  const { layers } = getState().model;
  const uses = scopeOf(layer) === "template" ? 0 : usesOf(layers, layer).length;
  return Math.max(nodesOf(layer.id).length, uses);
}
const times = (count: number) => (count > 1 ? ` ×${count}` : "");

/** Says that a layer stands for several elements, and lets a person edit all of them. */
export function SharedBadge({ layer }: { layer: Layer }) {
  useGeometry();
  const layers = useStudio(layersOf);
  const locked = useStudio(isLocked);
  const scope = scopeOf(layer);
  const home = definitionOf(layers, layer);
  if (!scope && !home) return null;
  const inside = scope === "definition" && home && !layer.local;
  const count = countOf(layer);
  const title =
    scope === "template"
      ? `Repeated${times(count)}`
      : home
        ? `Component used${times(usesOf(layers, layer).length)}`
        : `Shared${times(count)}`;
  const text =
    scope === "template"
      ? `${layer.placement?.reason ?? "Repeated by code"}. One element makes all of them.`
      : inside
        ? `Part of ${home.name}. A change shows in every use of it.`
        : home
          ? `${home.name} is defined in line ${home.line} of this file. The properties here are those of this use.`
          : `${layer.placement?.reason ?? "It is shown in more than one place"}.`;
  const missing = missingConsent(layer).length > 0;
  return (
    <section className="shared-badge" aria-label="Shared layer">
      <Glyph name="repeat" size={14} />
      <div>
        <strong>{title}</strong>
        <p>{text}</p>
        <div className="shared-actions">
          {scope &&
            (missing ? (
              <Button
                type="button"
                disabled={locked}
                onClick={() => void consentTo([layer.id])}
              >
                {scope === "template" ? "Edit all rows" : "Edit all uses"}
              </Button>
            ) : (
              <small>Changes affect all of them.</small>
            ))}
          {home && (
            <Button
              type="button"
              variant="toolbar"
              onClick={() => {
                showCode(home.line);
                if (!home.root) return;
                select(home.root.id);
                reveal(home.root.id);
              }}
            >
              Go to definition
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

/** Asked once in a session, before the first edit that changes more than one element. */
export function SharedDialog() {
  const asking = useStudio((s) => s.asking);
  const layer = useStudio((s) =>
    s.asking ? layerById(s, s.asking.layer) : undefined,
  );
  const button = useRef<HTMLButtonElement>(null);
  const shown = useRef({ title: "", text: "", yes: "" });
  if (asking && layer) {
    const count = countOf(layer);
    const rows = scopeOf(layer) === "template";
    const what = rows ? "rows" : "instances";
    const all =
      count > 1 ? `all ${count} ${what}` : `every ${what.slice(0, -1)}`;
    const list = asking.place && layer.scoped?.list;
    // Without the list, one part of each row goes away and the rows stay.
    const gone = list && asking.remove;
    shown.current = {
      title: gone ? `This removes ${all}` : `This affects ${all}`,
      text: gone
        ? `${nameOfLayer(layer)} is one element that code repeats, so the whole list goes away with it. To remove a single row, change the data.`
        : list
          ? `${nameOfLayer(layer)} is one element that code repeats. Moving, copying or deleting it does that to the whole list. To change a single row, change the data.`
          : rows
            ? `${nameOfLayer(layer)} is one element that code repeats, so a change shows in ${all}.`
            : `${nameOfLayer(layer)} belongs to a component that is used more than once, so a change shows in ${all}.`,
      yes: `${gone ? "Remove" : "Change"} ${all}`,
    };
  }
  const { title, text, yes } = shown.current;
  return (
    <Dialog
      open={!!asking}
      onClose={() => settleConsent(false)}
      initialFocus={button}
      className="shared-dialog"
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <DialogBody>
        <p>{text}</p>
        <p>Studio asks this once until the page is loaded again.</p>
      </DialogBody>
      <DialogFooter>
        <Button type="button" onClick={() => settleConsent(false)}>
          Cancel
        </Button>
        <Button
          ref={button}
          type="button"
          variant="solid"
          onClick={() => settleConsent(true)}
        >
          {yes}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
