import { applyOverlay, inlineStyle, selectorOf } from "../client/overlay";
import { evaluatedModel } from "../client/screen";
import { boxOf, forgetLook } from "./measure";
import type { Box, Plan } from "./protocol";
import { stylesOf } from "./styles";

/*
 * Draws the positions of a drag while the pointer moves. `draw` puts rules into a style sheet,
 * which makes the browser look at every element again. Here the elements themselves get the styles,
 * and only those that changed. React does not know about that, so `clear` comes before it renders.
 */
type Place = { x: number; y: number };
type Written = {
  /** The `style` attribute without the drag, or null if there was none. */
  before: string | null;
  after: string;
  names: string[];
};
const written = new Map<HTMLElement, Written>();
let moves = "[]";
let unmove = () => {};
/** The styles that decide the layout, to tell when the carried elements have another place. */
let layout = "";
let carried: {
  id: string;
  node: HTMLElement;
  /** Its place without the drag, how far it is from there, and where it is in the plan. */
  at: Place;
  by: Place;
  index: number;
}[] = [];
let slot: Box | undefined;

const nodesOf = (id: string) => [
  ...document.querySelectorAll<HTMLElement>(selectorOf(id)),
];

function takeBack(node: HTMLElement, { before, after, names }: Written) {
  if (node.getAttribute("style") === after) {
    if (before === null) node.removeAttribute("style");
    else node.setAttribute("style", before);
    return;
  }
  // The app changed it meanwhile, which stays.
  for (const name of names) node.style.removeProperty(name);
}
/** Gives elements these styles and takes back those of the last time. */
function write(styles: ReadonlyMap<HTMLElement, ReadonlyMap<string, string>>) {
  for (const [node, last] of written)
    if (!styles.has(node)) {
      takeBack(node, last);
      written.delete(node);
      forgetLook(node);
    }
  for (const [node, own] of styles) {
    let last = written.get(node);
    if (last && node.getAttribute("style") !== last.after) {
      takeBack(node, last);
      last = undefined;
    }
    const before = last ? last.before : node.getAttribute("style");
    const text = [...own].map(([name, css]) => `${name}:${css}!important`);
    const wanted = [before, ...text].filter(Boolean).join(";");
    if (last?.after === wanted) continue;
    node.setAttribute("style", wanted);
    written.set(node, { before, after: wanted, names: [...own.keys()] });
  }
}

/** A value is typed, which maybe only React can show. */
let typing = false;
export const setTyping = (now: boolean) => void (typing = now);
export const isLive = () => typing || written.size > 0 || moves !== "[]";
/** Leaves the elements as they were before the drag. */
export function clearLive() {
  typing = false;
  write(new Map());
  unmove();
  unmove = () => {};
  moves = "[]";
  layout = "";
  carried = [];
  slot = undefined;
}

type Position = Pick<Plan, "commands" | "carried">;
/** Whether a position can be drawn here. The others need more than styles and moves. */
export const canDraw = ({ commands, carried }: Position) =>
  !carried?.strays &&
  commands.every((c) =>
    c.type === "set"
      ? typeof c.value !== "object" &&
        (c.name === "style" ? c.path?.length === 1 : !c.path)
      : // A copy lies below the element that moves on.
        c.type === "move" || c.type === "duplicate",
  );

/**
 * Draws a position over the last one. Returns where the carried elements belong. `moved` tells
 * that the page may have changed by itself.
 */
export function drawLive(plan: Position, moved: boolean): Box | undefined {
  const layers = evaluatedModel()?.layers ?? [];
  const styles = new Map<HTMLElement, Map<string, string>>();
  const give = (node: HTMLElement, name: string, css: string) => {
    let own = styles.get(node);
    if (!own) styles.set(node, (own = new Map()));
    // The last one wins, also over a shorthand before it.
    own.delete(name);
    own.set(name, css);
  };
  const order = plan.commands.filter((c) => c.type === "move");
  for (const command of plan.commands) {
    if (command.type !== "set" || typeof command.value === "object") continue;
    const nodes = nodesOf(command.id);
    if (!nodes.length) continue;
    const { id, name, value } = command;
    const own =
      name === "style"
        ? inlineStyle(String(command.path![0]), value)
        : stylesOf(nodes[0], layers, id, name, value);
    for (const [property, css] of own)
      for (const node of nodes) give(node, property, css);
  }
  const wanted = JSON.stringify(order);
  const key = JSON.stringify([plan.commands, plan.carried?.ids]);
  const same = key === layout && !moved;
  layout = key;
  if (wanted !== moves) {
    unmove();
    moves = wanted;
    unmove = applyOverlay(document.body, order, () => []);
  }
  if (!plan.carried) {
    write(styles);
    carried = [];
    return (slot = undefined);
  }
  const { ids, instance, to } = plan.carried;
  if (!same) {
    const before = new Map(carried.map(({ node, by }) => [node, by]));
    const own = new Map(styles);
    // They keep their places on the pointer while the others are laid out.
    for (const [node, by] of before)
      own.set(node, new Map([...(own.get(node) ?? []), ...lifted(by)]));
    write(own);
    carried = ids.flatMap((id, i) => {
      const nodes = nodesOf(id);
      const node = nodes[ids.length > 1 ? 0 : instance] ?? nodes[0];
      if (!node) return [];
      const { x, y } = boxOf(node);
      const by = before.get(node) ?? { x: 0, y: 0 };
      return [{ id, node, at: { x: x - by.x, y: y - by.y }, by, index: i }];
    });
    slot = carried.length ? around(carried) : undefined;
  }
  for (const one of carried) {
    const { x, y } = to[one.index];
    one.by = { x: x - one.at.x, y: y - one.at.y };
    for (const node of nodesOf(one.id))
      for (const [name, css] of lifted(one.by)) give(node, name, css);
  }
  write(styles);
  return slot;
}
/** A filter, because the opacity is a value that Studio shows. */
const lifted = ({ x, y }: Place): [string, string][] => [
  ["translate", `${x}px ${y}px`],
  ["filter", "opacity(.6)"],
];
function around(all: typeof carried): Box {
  const boxes = all.map(({ node, at }) => ({ ...boxOf(node), ...at }));
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
}
