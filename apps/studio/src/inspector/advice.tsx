import type { Layer } from "../../../../tooling/catalog";
import { layersOf, useStudio } from "../state/store";
import { childrenOf } from "../state/tree";
import { isNox } from "./sections";

const destroys =
  /\b(delete|remove|erase|discard|destroy|reset|revoke|clear all|deactivate)\b/i;
/** What Nox decides about a component, where people look for a control that is not there. */
function adviceFor(layer: Layer, layers: readonly Layer[]) {
  if (!isNox(layer)) return;
  if (layer.name === "Section") {
    const inside = childrenOf(layers, layer.id);
    return `The theme decides about the space inside a Section. ${
      inside.some((l) => l.name === "Stack")
        ? "The Stack in it has a gap and a padding to change."
        : "Put a Stack in it for a gap and a padding of your own."
    }`;
  }
  const text = layer.fields.find((f) => f.name === "content")?.value;
  if (layer.name === "Button" && destroys.test(String(text ?? "")))
    return "Nox has no variant for a dangerous action: default, solid, outline and toolbar are all there are. Use outline or default here, so that the safe action is the one that stands out, and ask in a Dialog before it happens.";
}
export function Advice({ layer }: { layer: Layer }) {
  const text = adviceFor(layer, useStudio(layersOf));
  return text ? (
    <section className="inspector-section" aria-label="Advice">
      <p className="inspector-hint">{text}</p>
    </section>
  ) : null;
}
