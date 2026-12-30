import type { ReactNode } from "react";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import { Button, Tabs } from "@lesomnus/nox";
import { Glyph } from "../icons";
import { getState, setPanel, setState, useStudio } from "../state/store";
import { panelsIn, type PanelSlot, type StudioPanel } from "./registry";
import "./slot.css";

/** One area of the window with the panel that is shown in it, and tabs for the others. */
function Area({
  name,
  label,
  tabs,
  panels,
  active,
  choose,
  children,
}: {
  name: string;
  label: string;
  /** What the list of tabs is called. */
  tabs: string;
  panels: StudioPanel[];
  active: StudioPanel;
  choose: (panel: StudioPanel) => void;
  /** Buttons on the right. */
  children?: ReactNode;
}) {
  const Panel = active.component;
  const file = useStudio((s) => s.model.file);
  const several = panels.length > 1;
  return (
    <section className="slot" data-slot={name} aria-label={label}>
      <header>
        {several ? (
          <Tabs
            aria-label={tabs}
            effect="none"
            prefix={`tab-${name}`}
            panelId={`panel-${name}`}
            value={active.id}
            onValueChange={(id) => choose(panels.find((p) => p.id === id)!)}
            items={panels.map(({ id, title, word = title, icon }) => ({
              id,
              label: word,
              icon,
            }))}
          />
        ) : (
          <h2>{active.title}</h2>
        )}
        <div className="slot-actions">{children}</div>
      </header>
      <div
        className="slot-body"
        id={`panel-${name}`}
        role={several ? "tabpanel" : undefined}
        aria-label={several ? active.title : undefined}
      >
        <Panel key={active.perScreen ? `${active.id} ${file}` : active.id} />
      </div>
    </section>
  );
}

function HeaderButton({
  label,
  onClick,
  children,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      className="icon-button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
const Together = () => (
  <HeaderButton
    label="Show panels as tabs"
    onClick={() => setState({ split: false })}
  >
    <Glyph name="tabs" size={14} />
  </HeaderButton>
);

/** One resizable area of the window and the panels registered for it. */
export function Slot({ slot, label }: { slot: PanelSlot; label: string }) {
  const { tab } = useStudio((s) => s.panels[slot]);
  const panels = panelsIn(slot);
  const active = panels.find((p) => p.id === tab) ?? panels[0];
  if (!active) return null;
  const close = () => setPanel(slot, { open: false });
  return (
    <Area
      name={slot}
      label={label}
      tabs={label}
      panels={panels}
      active={active}
      choose={({ id }) => setPanel(slot, { tab: id })}
    >
      {slot === "aside" && <Together />}
      {slot === "left" || slot === "right" ? (
        <HeaderButton
          label={slot === "left" ? "Hide left panel" : "Hide right panel"}
          onClick={close}
        >
          <Glyph
            name={slot === "left" ? "panelLeft" : "panelRight"}
            size={14}
          />
        </HeaderButton>
      ) : (
        <HeaderButton label={`Close ${label}`} onClick={close}>
          <CloseIcon size={14} />
        </HeaderButton>
      )}
    </Area>
  );
}

/** The right side of the window, where the properties and the assistant share one place. */
export function Dock({
  assistant,
  properties,
  splits,
}: {
  /** The assistant is in front. */
  assistant: boolean;
  /** There is something to design, so the properties are of use. */
  properties: boolean;
  /** Both fit next to each other. */
  splits: boolean;
}) {
  const right = useStudio((s) => s.panels.right.tab);
  const aside = useStudio((s) => s.panels.aside.tab);
  const own = panelsIn("right");
  const others = panelsIn("aside");
  const panels = [...(properties ? own : []), ...others];
  const [group, tab] = assistant ? [others, aside] : [own, right];
  const active = group.find((p) => p.id === tab) ?? group[0];
  if (!active) return null;
  return (
    <Area
      name="right"
      label={active.title}
      tabs="Right panel"
      panels={panels}
      active={active}
      choose={showPanel}
    >
      {properties && others.length > 0 && (
        <HeaderButton
          label={
            splits
              ? "Show panels side by side"
              : "The window is too narrow for two panels side by side"
          }
          disabled={!splits}
          onClick={() => {
            setState({ split: true });
            setPanel("right", { open: true });
            setPanel("aside", { open: true });
          }}
        >
          <Glyph name="split" size={14} />
        </HeaderButton>
      )}
      <HeaderButton label="Hide right panel" onClick={hideDock}>
        <Glyph name="panelRight" size={14} />
      </HeaderButton>
    </Area>
  );
}
/** Brings a panel of the right side to the front. */
export function showPanel({ id, slot }: Pick<StudioPanel, "id" | "slot">) {
  setPanel(slot, { open: true, tab: id });
  if (slot === "right" && !getState().split) setPanel("aside", { open: false });
}
function hideDock() {
  setPanel("right", { open: false });
  setPanel("aside", { open: false });
}
