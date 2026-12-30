import type { Layer, Property } from "../../../../tooling/catalog";
import { importsOf } from "./foreign";
import { refusalOfNew } from "./nesting";
import { isContent, isRun, keepEdges } from "./runs";
import {
  consented,
  getState,
  nameOfLayer,
  notify,
  potentialLayers,
  runCode,
} from "./store";
import { withScope } from "./shared";
import { routers } from "./wiring";

/**
 * The tags of a new link. Only a file that has the `Link` of its router gets another one, because
 * that fails outside of the router.
 */
export function linkFor(source: string) {
  for (const { module, name, local } of importsOf(source))
    if (
      Object.hasOwn(routers, module) &&
      name === (module === "next/link" ? "default" : "Link")
    )
      return `<${local} ${routers[module]}="/"></${local}>`;
  return `<a href="#"></a>`;
}

/** Whether a text comes from code that has no elements, such as `{person.name}`. */
const isCode = (layer: Layer, { locked, unlock }: Property) =>
  !layer.locked &&
  !unlock &&
  !!locked?.includes("{") &&
  // What `children` is depends on every use.
  !/<[A-Za-z>/]|\bchildren\b/.test(locked);
/** Why a text of a layer cannot be in a link, or undefined if it can. */
export function whyNoLink(layer: Layer, name = "content") {
  const field = layer.fields.find((f) => f.name === name);
  if (field && isContent(name) && isCode(layer, field))
    return refusalOfNew(potentialLayers(), layer, "a");
  if (!isContent(name) || typeof field?.value !== "string" || field.locked)
    return "This text comes from code or is a property. Only text in an element can be a link.";
  if (!field.value.trim()) return "There is no text to make a link of.";
  return refusalOfNew(potentialLayers(), layer, "a");
}

type Part = {
  /** What the text is now, if somebody is still typing it. */
  text: string;
  /** The selected part of it, as a text field counts. */
  start: number;
  end: number;
};
/** Puts a link around the text of a layer, or around a part of it, as one step. */
export function makeLink(id: string, name = "content", part?: Part) {
  const layer = potentialLayers().find((l) => l.id === id);
  if (!layer) return;
  const problem = whyNoLink(layer, name);
  if (problem) return void notify(problem);
  const { revision } = getState().model;
  const field = layer.fields.find((f) => f.name === name)!;
  const old = String(field.value);
  const text = !part
    ? old
    : isRun(name)
      ? keepEdges(old, part.text)
      : part.text;
  const count = (text: string) => [...text].length;
  // The spaces next to other elements are not in the text field.
  const lead = part && isRun(name) ? /^\s*/.exec(old)![0].length : 0;
  const skipped = part && isRun(name) ? /^\s*/.exec(part.text)![0].length : 0;
  const at = (offset: number) =>
    lead + Math.max(0, count(part!.text.slice(0, offset)) - skipped);
  const what = nameOfLayer(layer).slice(0, 60);
  return consented([id], false, "Make a link", ([id]) =>
    runCode(
      [
        ...(text === old
          ? []
          : [
              withScope(
                { type: "set" as const, id, name, value: text },
                getState().model.layers,
              ),
            ]),
        {
          type: "wrap_text" as const,
          id,
          name,
          ...(part && {
            start: at(part.start),
            end: Math.min(at(part.end), count(text)),
          }),
          code: linkFor(getState().source),
        },
      ],
      `Make a link in ${what}`,
      revision,
      { follow: "new" },
    ),
  );
}
