import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import { Button, Tabs } from "@lesomnus/nox";
import { setPanel, useStudio } from "../state/store";
import { panelsIn, type PanelSlot } from "./registry";
import "./slot.css";

/** One resizable area of the window and the panels registered for it. */
export function Slot({ slot, label }: { slot: PanelSlot; label: string }) {
  const { tab } = useStudio((s) => s.panels[slot]);
  const panels = panelsIn(slot);
  const active = panels.find((p) => p.id === tab) ?? panels[0];
  if (!active) return null;
  const Panel = active.component;
  const closable = slot === "bottom" || slot === "aside";
  return (
    <section className="slot" data-slot={slot} aria-label={label}>
      <header>
        {panels.length > 1 ? (
          <Tabs
            aria-label={label}
            effect="none"
            prefix={`tab-${slot}`}
            panelId={`panel-${slot}`}
            value={active.id}
            onValueChange={(tab) => setPanel(slot, { tab })}
            items={panels.map(({ id, title, icon }) => ({
              id,
              label: title,
              icon,
            }))}
          />
        ) : (
          <h2>{active.title}</h2>
        )}
        {closable && (
          <Button
            type="button"
            className="icon-button"
            aria-label={`Close ${label}`}
            onClick={() => setPanel(slot, { open: false })}
          >
            <CloseIcon size={14} />
          </Button>
        )}
      </header>
      <div
        className="slot-body"
        id={`panel-${slot}`}
        role={panels.length > 1 ? "tabpanel" : undefined}
        aria-label={panels.length > 1 ? active.title : undefined}
      >
        <Panel />
      </div>
    </section>
  );
}
