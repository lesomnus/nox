import type { Layer } from "../../../../tooling/catalog";
import {
  fieldOf,
  lacks,
  sentence,
  type Alignment,
  type Plan,
  type Refused,
  type Shown,
  type Values,
} from "./align";
import { plainStyle } from "./html";
import { nameOfLayer } from "./store";
import { childrenOf } from "./tree";

/*
 * Aligns what is in an element that puts its children one below another, with nothing but CSS: auto
 * margins and the alignment of text for one of them, and a flex column for all.
 */

const refuse = (reason: string): Refused => ({ reason });
/** A component can have a property of its own for it. */
const valueOf = (layer: Layer, name: string) =>
  fieldOf(layer, plainStyle(layer, name))?.value ?? fieldOf(layer, name)?.value;
const listed = (names: readonly string[]) =>
  names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
    : names[0];
const namesOf = (layers: readonly Layer[]) =>
  listed([...new Set(layers.map(nameOfLayer))]);
const styled = (layer: Layer, values: Values): Values =>
  Object.fromEntries(
    Object.entries(values).map(([name, v]) => [plainStyle(layer, name), v]),
  );
/** Why a layer cannot have these values, or undefined if it can. */
const objection = (layer: Layer, values: Values) =>
  Object.entries(values)
    .map(([name, v]) => lacks(layer, plainStyle(layer, name), String(v)))
    .find(Boolean);

const sides = { start: "left", center: "center", end: "right" };
/** The margins that move an element to one side. What pushes it elsewhere now has to go. */
function margins(layer: Layer, to: keyof typeof sides): Values {
  // Without a value of its own, the margin for all sides applies again.
  const none = valueOf(layer, "margin") === undefined ? undefined : 0;
  return {
    marginLeft: to === "start" ? none : "auto",
    marginRight: to === "center" ? "auto" : none,
  };
}
const hasSize = (layer: Layer) => {
  const width = valueOf(layer, "width");
  return (
    valueOf(layer, "maxWidth") !== undefined ||
    typeof width === "number" ||
    (typeof width === "string" && !/^(100%|auto|fill)$/.test(width))
  );
};

/** The outermost layer has only the page around it. */
export function planOutermost(
  chosen: readonly Layer[],
  { axis, to }: Alignment,
): Plan | Refused {
  const [layer, ...more] = chosen;
  if (more.length || !layer || to === "between" || axis === "y")
    return refuse(
      "The outermost layer has nothing around it to be aligned in.",
    );
  const name = nameOfLayer(layer);
  // Only an element is sure to have margins.
  if (!layer.html)
    return refuse(
      `${name} is the outermost layer. Put something around it with Shift+A, then select ${name} in that and align it.`,
    );
  const lack = objection(layer, { marginLeft: "auto", marginRight: "auto" });
  if (lack) return refuse(sentence(lack));
  if (!hasSize(layer))
    return refuse(
      `${name} is as wide as the page, so there is no room to align it. Give it a width or a max width first.`,
    );
  return {
    set: [[layer.id, styled(layer, margins(layer, to))]],
    note: moved(name, to, "the page"),
  };
}
const moved = (name: string, to: keyof typeof sides, around: string) =>
  to === "start"
    ? `${name} is at the left of ${around} again, without auto margins.`
    : `${to === "center" ? "Auto margins center" : "An auto margin puts"} ${name} ${to === "center" ? "in" : "at the right of"} ${around}.`;

export function planBlock(
  layers: readonly Layer[],
  parent: Layer,
  chosen: readonly Layer[],
  { axis, to }: Alignment,
  shown: Shown | undefined,
  isHidden: (id: string) => boolean,
): Plan | Refused {
  const name = nameOfLayer(parent);
  if (!shown?.children)
    return refuse(
      `The canvas does not show ${name} now, so Studio cannot tell how it lays out what is in it.`,
    );
  const { display } = shown;
  const cell = display === "table-cell";
  if (display.startsWith("table") && !cell && display !== "table-caption")
    return refuse(`${name} is a part of a table, which places its cells.`);
  if (display === "inline" || display === "contents")
    return refuse(
      `${name} has no box of its own to align things in. Align ${name} itself.`,
    );
  const of = (layer: Layer) =>
    shown.children![layer.id] ?? { display: "block" };
  const flows = (l: Layer) =>
    l.prop === undefined && !isHidden(l.id) && !of(l).placed;
  const children = childrenOf(layers, parent.id).filter(flows);
  const out = chosen.filter((l) => of(l).placed);
  if (out.length)
    return refuse(
      `${namesOf(out)} is out of the flow of ${name}. Its Left and Top say where it is.`,
    );
  const inline = (l: Layer) => of(l).display.startsWith("inline");
  const all = children.every((l) => chosen.includes(l));
  const count = children.length;
  /** Advises to select everything, but only where that works. */
  const together = (reason: string): Refused => {
    if (all) return refuse(reason);
    const plan = planBlock(
      layers,
      parent,
      children,
      { axis, to },
      shown,
      isHidden,
    );
    return refuse(
      "set" in plan
        ? `${reason} Select all ${count} layers in ${name} to align them together.`
        : [...new Set([reason, plan.reason])].join(" "),
    );
  };
  const line = children.every(inline);

  /** Turns the container into a flex one, and says so. */
  const flex = (values: Values, column: boolean): Plan | Refused => {
    if (shown.text)
      return refuse(
        `${name} has text of its own between these, which would come apart. Put the text into an element first.`,
      );
    if (cell)
      return refuse(`${name} is a cell of a table and has to stay one.`);
    const set = {
      display: "flex",
      ...(column && { flexDirection: "column" }),
      ...values,
    };
    const lack = objection(parent, set);
    if (lack) return refuse(sentence(lack));
    const [[property, value]] = Object.entries(values);
    const words = property.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
    const split = children.filter(
      (l, i) =>
        inline(l) &&
        ((children[i - 1] && inline(children[i - 1])) ||
          (children[i + 1] && inline(children[i + 1]))),
    );
    return {
      set: [[parent.id, styled(parent, set)]],
      note: [
        `${name} is a flex ${column ? "column" : "row"} now, with ${words} ${value}.`,
        ...(column && split.length
          ? [`${namesOf(split)} shared a line and are in lines of their own.`]
          : []),
        ...(property === "justifyContent" &&
        column &&
        shown.room !== undefined &&
        shown.room < 1
          ? [`Nothing moves until ${name} is higher than what is in it.`]
          : []),
      ].join(" "),
    };
  };
  /** The lines of text in an element, which is also what an inline one is a part of. */
  const words = (layer: Layer, to: keyof typeof sides, now?: string) => {
    if (to === "start" && /^(start|left|)$/.test(now ?? ""))
      return refuse(`What is in ${nameOfLayer(layer)} is at the left already.`);
    const lack = objection(layer, { textAlign: to });
    if (lack) return refuse(sentence(lack));
    return {
      set: [[layer.id, styled(layer, { textAlign: to })]],
      note: `Text align of ${nameOfLayer(layer)} is ${to} now.`,
    } satisfies Plan;
  };
  /** One of them by itself. */
  const alone = (layer: Layer, to: keyof typeof sides): Plan | Refused => {
    const own = nameOfLayer(layer);
    const { fills, words: text, textAlign, from = 0 } = of(layer);
    if (inline(layer))
      return to === "start" && all
        ? refuse(`${own} is at the left of ${name} already.`)
        : together(`${own} is on a line with others in ${name}.`);
    if (text && fills && !hasSize(layer)) return words(layer, to, textAlign);
    const lack = lacks(layer, plainStyle(layer, "marginLeft"), "auto");
    if (hasSize(layer) || !fills || lack) {
      const values = margins(layer, to);
      if (to === "start" && from < 1)
        return refuse(`${own} is at the left of ${name} already.`);
      if (lack) return together(sentence(lack));
      if (to === "start" && valueOf(layer, "marginLeft") === undefined)
        values.marginLeft = 0;
      return {
        set: [[layer.id, styled(layer, values)]],
        note: moved(own, to, name),
      };
    }
    return refuse(
      `${own} is as wide as ${name}, so there is no room to align it. Give it a width or a max width first.`,
    );
  };

  if (axis === "y") {
    if (!all)
      return together(
        `${name} puts what is in it one below another, so one of them cannot move up or down by itself.`,
      );
    if (line && count > 1)
      return to === "between"
        ? refuse(
            `These are on a line in ${name}, so there is nothing to distribute up and down.`,
          )
        : flex({ alignItems: to }, false);
    if (to === "between" && count < 2)
      return refuse("Distributing needs two or more layers.");
    return to === "start"
      ? refuse(`These are at the top of ${name} already.`)
      : flex({ justifyContent: to === "between" ? "space-between" : to }, true);
  }
  if (to === "between") {
    if (!line)
      return refuse(
        `${name} puts what is in it one below another, so there is nothing to distribute sideways.`,
      );
    if (!all)
      return together(`The distances in ${name} are for all of its layers.`);
    return count < 2
      ? refuse("Distributing needs two or more layers.")
      : flex({ justifyContent: "space-between" }, false);
  }
  const shifted = !/^(start|left|)$/.test(shown.textAlign ?? "");
  if (all && to === "start" && shifted && children.some(inline))
    return words(parent, to, shown.textAlign);
  if (all && (line || shown.text || (cell && children.some(inline))))
    return words(parent, to, shown.textAlign);
  if (all && count > 1 && !cell && to !== "start")
    return flex({ alignItems: to }, true);

  const plans = chosen.map((l) => alone(l, to));
  const good = plans.flatMap((p) => ("set" in p ? [p] : []));
  const bad = plans.flatMap((p) => ("reason" in p ? [p.reason] : []));
  if (good.length)
    return {
      set: good.flatMap((p) => p.set),
      note: [...new Set([...good.map((p) => p.note!), ...bad])].join(" "),
    };
  // A component has no margins, and what is around it can align it.
  if (
    all &&
    count === 1 &&
    to !== "start" &&
    lacks(chosen[0], plainStyle(chosen[0], "marginLeft"), "auto")
  )
    return flex({ alignItems: to }, true);
  return refuse([...new Set(bad)].join(" "));
}
