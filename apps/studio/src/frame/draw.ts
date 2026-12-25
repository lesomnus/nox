import { applyOverlay } from "../client/overlay";
import { evaluatedModel } from "../client/screen";
import { boxOf, forgetLook } from "./measure";
import type { Box, Plan, Trial } from "./protocol";
import { stylesOf } from "./styles";

const layers = () => evaluatedModel()?.layers ?? [];
const apply = (commands: Plan["commands"]) =>
  applyOverlay(document.body, commands, (node, id, name, value) =>
    stylesOf(node, layers(), id, name, value),
  );
const find = (id: string, instance: number) => {
  const nodes = document.querySelectorAll<HTMLElement>(
    `[data-nox-node="${CSS.escape(id)}"]`,
  );
  return nodes[instance] ?? nodes[0] ?? null;
};

let restore = () => {};
/** The last plan only changed properties. */
let plain = true;
/** Leaves the elements as React knows them, before it renders the next version. */
export const undraw = () => restore();

/** Draws what the running screen does not show yet. Returns where the carried elements belong. */
export function draw(plan: Plan | undefined): Box | undefined {
  // The rules of the last plan go after the new ones are there. Reading a style between the two
  // would make the browser lay out the page twice.
  const next = plan?.commands.every((c) => c.type === "set") && !plan.carried;
  const before = restore;
  if (!plain || !next) before();
  plain = !!next;
  if (!plan) return;
  // What is drawn changes the look of these elements, and so does taking it back.
  const drawn = plan.commands.map((c) => find(c.id, 0));
  drawn.forEach(forgetLook);
  const undo = apply(plan.commands);
  const lift = document.createElement("style");
  lift.dataset.noxOverlay = "";
  if (plain) before();
  restore = () => {
    restore = () => {};
    lift.remove();
    undo();
    drawn.forEach(forgetLook);
  };
  const { carried } = plan;
  if (!carried) return;
  const slots: Box[] = [];
  if (carried.strays) {
    const outside = carried.ids.map((id) => {
      const node = find(id, 0);
      const { width, height } = node ? boxOf(node) : { width: 0, height: 0 };
      return `[data-nox-node="${CSS.escape(id)}"]{position:absolute!important;width:${width}px!important;height:${height}px!important;margin:0!important}`;
    });
    lift.textContent = outside.join("");
    document.head.append(lift);
  }
  const rules = carried.ids.map((id, i) => {
    const node = find(id, carried.ids.length > 1 ? 0 : carried.instance);
    if (!node) return "";
    const at = boxOf(node);
    slots.push(at);
    const { x, y } = carried.to[i];
    return `[data-nox-node="${CSS.escape(id)}"]{translate:${x - at.x}px ${y - at.y}px!important;opacity:.6!important}`;
  });
  lift.textContent += rules.join("");
  document.head.append(lift);
  if (!slots.length || carried.strays) return;
  const x = Math.min(...slots.map((r) => r.x));
  const y = Math.min(...slots.map((r) => r.y));
  return {
    x,
    y,
    width: Math.max(...slots.map((r) => r.x + r.width)) - x,
    height: Math.max(...slots.map((r) => r.y + r.height)) - y,
  };
}

/** Measures an element with other values, on top of what is drawn, and leaves no trace. */
export function tryOut({ id, instance, values }: Trial): Box | null {
  const node = find(id, instance);
  if (!node) return null;
  const undo = apply(
    Object.entries(values).map(([name, value]) => ({
      type: "set",
      id,
      name,
      value,
    })),
  );
  const box = boxOf(node);
  undo();
  return box;
}
