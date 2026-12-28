import { conditionalOf } from "../canvas/conditional";
import { onGeometry } from "../canvas/dom";
import { partsOfField, nameIn, notesFor } from "../state/conditional";
import { classesOfTag } from "../state/sheets";
import { getSession, getState } from "../state/store";
import type { Layer } from "../../../../tooling/catalog";

/*
 * Tells AI sessions what only a browser knows: which styles apply to an element at some widths or
 * in some states only. They read it next to the layers.
 */
const PAUSE = 300;
const NODES_MAX = 300;

/** The texts for each property of a layer, those of a whole padding before those of a side. */
function textsOf(layer: Layer, revision: string, source: string, file: string) {
  const rules = conditionalOf(layer.id, revision);
  if (!rules.length) return;
  const classes = classesOfTag(layer.opening, source, file);
  const found: Record<string, string[]> = {};
  const told = new Set<string>();
  const fields = layer.fields
    .map((field) => ({ field, parts: partsOfField(layer, field.name) }))
    .filter(({ parts }) => parts.length)
    .sort((a, b) => b.parts.length - a.parts.length);
  for (const { field, parts } of fields) {
    const set = field.value !== undefined || field.locked !== undefined;
    const notes = notesFor(rules, layer, [field.name], (rule) =>
      nameIn(rule, classes),
    ).filter((n) => set || !n.beaten);
    if (!notes.length || (!set && parts.every((p) => told.has(p)))) continue;
    for (const part of parts) told.add(part);
    found[field.name] = notes.map(
      ({ value, when, by, beaten }) =>
        `${value} ${when}, by ${by}${beaten ? ", which this value overrides" : ""}`,
    );
  }
  return Object.keys(found).length ? found : undefined;
}

/** Publishes it whenever the canvas shows something else. */
export function publishConditions() {
  let last = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const publish = () => {
    timer = undefined;
    const { client, document } = getSession();
    const { model, source } = getState();
    if (client.status !== "ready") return;
    const { revision, file, layers } = model;
    const nodes = Object.fromEntries(
      layers
        .flatMap((layer) => {
          const texts = textsOf(layer, revision, source, file);
          return texts ? [[layer.id, texts] as const] : [];
        })
        .slice(0, NODES_MAX),
    );
    const key = JSON.stringify([
      ...[client.state?.epoch, client.session, document],
      ...(Object.keys(nodes).length ? [revision, nodes] : []),
    ]);
    if (key === last) return;
    last = key;
    client
      .call("conditions.publish", { document, revision, nodes })
      // The next measurement tries again.
      .catch(() => (last = ""));
  };
  return onGeometry(() => (timer ??= setTimeout(publish, PAUSE)));
}
