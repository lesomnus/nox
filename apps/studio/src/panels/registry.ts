import type { ComponentType, ReactNode } from "react";

/**
 * Where a panel appears. `left` and `right` are always visible and show one tab
 * per panel. `bottom` opens from the status bar. `aside` is a separate column
 * right of the inspector, so an assistant can stay open next to the properties.
 * `bottom` and `aside` take no space until a panel registers there.
 */
export type PanelSlot = "left" | "right" | "bottom" | "aside";
export type StudioPanel = {
  id: string;
  title: string;
  /** What its tab shows after the icon, if the title changes with what is in it. */
  word?: ReactNode;
  slot: PanelSlot;
  icon?: ReactNode;
  /** Lower numbers come first. Built-in panels use 0 to 90. */
  order?: number;
  component: ComponentType;
  /** Starts anew with every screen, because what it remembers is about that one. */
  perScreen?: boolean;
};

const panels: StudioPanel[] = [];
/** Register before the app renders. Registering an existing id replaces it. */
export function registerPanel(panel: StudioPanel) {
  const index = panels.findIndex((p) => p.id === panel.id);
  if (index >= 0) panels.splice(index, 1);
  panels.push(panel);
  panels.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}
export const panelsIn = (slot: PanelSlot) =>
  panels.filter((panel) => panel.slot === slot);
