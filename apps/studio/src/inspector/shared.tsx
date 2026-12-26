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
import { showCode } from "../code/reveal";
import { Glyph } from "../icons";
import {
  consentTo,
  isLocked,
  layerById,
  nameOf,
  nameOfLayer,
  settleConsent,
  useStudio,
  wholeModel,
} from "../state/store";
import { useApp } from "../state/app";
import { usesIn } from "../state/component";
import { editComponent, isEditable } from "../state/screens";
import { missingConsent, scopeOf } from "../state/shared";

/** How often a layer is on the screen, or 0 if the app shows none of them now. */
const countOf = (layer: Layer) => nodesOf(layer.id).length;
const times = (count: number) => (count > 1 ? ` ×${count}` : "");

/** Says that a layer stands for several elements, and lets a person edit all of them. */
export function SharedBadge({ layer }: { layer: Layer }) {
  useGeometry();
  const locked = useStudio(isLocked);
  const inside = useStudio((s) => !!s.component);
  const scope = scopeOf(layer);
  // Whoever opened a component by itself knows where a change shows.
  if (!scope || (scope === "definition" && inside)) return null;
  const count = countOf(layer);
  const rows = scope === "template";
  const reason = layer.placement?.reason;
  const missing = missingConsent(layer).length > 0;
  return (
    <section className="shared-badge" aria-label="Shared layer">
      <Glyph name="repeat" size={14} />
      <div>
        <strong>
          {rows ? "Repeated" : "Shared"}
          {times(count)}
        </strong>
        <p>
          {rows
            ? `${reason ?? "Repeated by code"}. One element makes all of them.`
            : `${reason ?? "It is shown in more than one place"}.`}
        </p>
        <div className="shared-actions">
          {missing ? (
            <Button
              type="button"
              disabled={locked}
              onClick={() => void consentTo([layer.id])}
            >
              {rows ? "Edit all rows" : "Edit all uses"}
            </Button>
          ) : (
            <small>Changes affect all of them.</small>
          )}
        </div>
      </div>
    </section>
  );
}

/** Says that a layer is one use of a component, whose inside is edited elsewhere. */
export function InstanceBadge({ layer }: { layer: Layer }) {
  const file = useStudio((s) => nameOf(s.model.file));
  const locked = useStudio((s) => s.mode !== "design");
  useApp();
  const { definition } = layer;
  if (!isEditable(layer)) return null;
  const { layers } = wholeModel();
  const uses = definition
    ? usesIn(layers, definition)
    : layers.filter(
        (l) => l.external && l.name === layer.name && l.module === layer.module,
      ).length;
  return (
    <section className="shared-badge" aria-label="Component">
      <Glyph name="Layer" size={14} />
      <div>
        <strong>Component used{times(uses)}</strong>
        <p>
          {definition
            ? `${layer.name} is defined in line ${definition.line} of ${file}.`
            : `${layer.name} comes from ${layer.module}.`}{" "}
          The properties here are those of this use.
        </p>
        <div className="shared-actions">
          <Button
            type="button"
            variant="outline"
            disabled={locked}
            title="Open the component by itself (Enter)"
            onClick={() => void editComponent(layer.id)}
          >
            Edit component
          </Button>
          {definition && (
            <Button type="button" onClick={() => showCode(definition.line)}>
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
            : `${nameOfLayer(layer)} is made by code that is used more than once, so a change shows in ${all}.`,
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
