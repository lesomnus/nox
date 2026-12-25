import { useSyncExternalStore, type ComponentType } from "react";
import { Dialog, Drawer } from "@lesomnus/nox";
import { evaluated } from "../client/screen";

type Props = { open?: boolean; "data-nox-node"?: string };

let opened: readonly string[] = [];
const listeners = new Set<() => void>();
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};
export const openedNow = () => opened;
/** Keeps these layers open. IDs belong to the version that is or is about to be rendered. */
export function keepOpen(ids: readonly string[]) {
  if (ids.join() !== opened.join()) {
    opened = ids;
    for (const notify of listeners) notify();
  }
  holdMenus();
}

function designed(Overlay: ComponentType<never>) {
  const Component = Overlay as ComponentType<Props>;
  function Designed(props: Props) {
    const id = props["data-nox-node"] ?? "";
    const kept = useSyncExternalStore(subscribe, () => opened.includes(id));
    return <Component {...props} open={kept || props.open} />;
  }
  Designed.displayName = Component.displayName ?? Component.name;
  return Designed;
}
const overlays = new Map<unknown, unknown>([
  [Dialog, designed(Dialog as ComponentType<never>)],
  [Drawer, designed(Drawer as ComponentType<never>)],
]);
/** What an element of the screen renders. `jsx-dev-runtime` asks for each of them. */
export function overlayOf<T>(type: T, props: unknown): T {
  const found = overlays.get(type);
  const layer =
    !!props && typeof props === "object" && "data-nox-node" in props;
  return found && layer ? (found as T) : type;
}

/** The nearest layer whose component rendered an element, as React keeps it on the element. */
function ownerOf(node: Element) {
  type Fiber = { memoizedProps?: Props | null; return: Fiber | null };
  const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"));
  let fiber = key && (node as unknown as Record<string, Fiber>)[key];
  while (fiber) {
    const id = fiber.memoizedProps?.["data-nox-node"];
    if (id) return id;
    fiber = fiber.return ?? undefined;
  }
}
const menus = new Set(["ValueMenu", "DatePicker"]);
const triggers = () => {
  const layers = evaluated()?.model.layers ?? [];
  const held = opened.filter((id) =>
    layers.some((l) => l.id === id && menus.has(l.name)),
  );
  if (!held.length) return [];
  return [
    ...document.querySelectorAll<HTMLElement>("[aria-haspopup][aria-expanded]"),
  ].filter((node) => held.includes(ownerOf(node) ?? ""));
};
/** Triggers that Studio opened, and when. */
const clicked = new Map<HTMLElement, number>();
/**
 * Menus keep to themselves whether they are open, so press their buttons. A menu closes when the
 * window changes its size, for example, and is opened again.
 */
export function holdMenus() {
  const held = triggers();
  const open = (node: HTMLElement) =>
    node.getAttribute("aria-expanded") === "true";
  for (const node of clicked.keys())
    if (!held.includes(node)) {
      clicked.delete(node);
      if (node.isConnected && open(node)) node.click();
    }
  const now = Date.now();
  for (const node of held) {
    // One that closes at once is not worth a fight.
    if (open(node) || now - (clicked.get(node) ?? 0) < 250) continue;
    clicked.set(node, now);
    node.click();
  }
}
