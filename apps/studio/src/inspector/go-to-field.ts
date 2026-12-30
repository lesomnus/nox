import { until } from "../canvas/capture";
import { getState, layerById, setPanel } from "../state/store";
import { runsOf } from "../state/runs";
import { spokenName } from "./sections";

/** Brings the field of a property in Properties to the front, with the keyboard in it. */
export async function goToField(id: string, name: string) {
  const layer = layerById(getState(), id);
  if (!layer) return;
  setPanel("right", { open: true, tab: "design" });
  if (!getState().split) setPanel("aside", { open: false });
  const label = spokenName(name, layer);
  const part = runsOf(layer).findIndex((f) => f.name === name);
  const find = () => {
    if (part >= 0)
      return document.querySelector<HTMLElement>(
        `.content-runs > :nth-child(${part + 1})`,
      );
    return [
      ...document.querySelectorAll<HTMLElement>(
        ".inspector-section :is(input, textarea, button)[aria-label]",
      ),
    ].find((field) => {
      const own = field.getAttribute("aria-label")!;
      return (
        own === label ||
        // One that code or a list decides about is a button.
        own.startsWith(`${label} is `)
      );
    });
  };
  const wanted = () => getState().selected === id;
  await until(() => !wanted() || !!find(), "").catch(() => {});
  const field = wanted() ? find() : undefined;
  if (!field) return;
  field.scrollIntoView({ block: "nearest" });
  field.focus();
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)
    field.select();
}
