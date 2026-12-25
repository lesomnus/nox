import { useLayoutEffect, useRef } from "react";
import { ResizeHandle } from "@lesomnus/nox";
import { CanvasRunCard, HolderBanner } from "./agent/banner";
import { Canvas } from "./canvas/canvas";
import { ProblemNotice } from "./canvas/problem-notice";
import { dom } from "./canvas/dom";
import { panBy } from "./canvas/view";
import type { EditSession } from "./client";
import { QuickInsert } from "./palette/quick-insert";
import { panelsIn, type PanelSlot } from "./panels/registry";
import { Slot } from "./panels/slot";
import { setPanel, useStudio } from "./state/store";
import { HelpDialog } from "./toolbar/help-dialog";
import { handleShortcut } from "./toolbar/shortcuts";
import { ErrorNotice, StatusBar } from "./toolbar/status-bar";
import { OpenDialog } from "./toolbar/open-dialog";
import { Toolbar } from "./toolbar/toolbar";

const limits: Record<PanelSlot, { min: number; max: number; size: number }> = {
  left: { min: 200, max: 420, size: 248 },
  right: { min: 240, max: 440, size: 272 },
  bottom: { min: 120, max: 560, size: 220 },
  aside: { min: 280, max: 640, size: 340 },
};
/** The handle sits on the inner edge, so right and bottom panels grow backwards. */
function PanelHandle({ slot, label }: { slot: PanelSlot; label: string }) {
  const { size } = useStudio((s) => s.panels[slot]);
  const { min, max, size: initial } = limits[slot];
  const flip = slot === "left" ? 1 : -1;
  return (
    <ResizeHandle
      axis={slot === "bottom" ? "vertical" : "horizontal"}
      label={label}
      value={flip * size}
      min={Math.min(flip * min, flip * max)}
      max={Math.max(flip * min, flip * max)}
      onChange={(value) => setPanel(slot, { size: Math.round(flip * value) })}
      onReset={() => setPanel(slot, { size: initial })}
    />
  );
}

export function Studio({ edit }: { edit: EditSession }) {
  const panels = useStudio((s) => s.panels);
  const preview = useStudio((s) => s.mode === "preview");
  const bottom = panels.bottom.open && panelsIn("bottom").length > 0;
  const aside = panels.aside.open && panelsIn("aside").length > 0;
  // Before the first paint, so that no key is lost once the screen shows.
  useLayoutEffect(() => {
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);
  // The frame stays where it is when the panels make room for the app.
  const left = useRef(0);
  useLayoutEffect(() => {
    const next = dom.viewport?.getBoundingClientRect().left ?? 0;
    if (left.current !== next && left.current) panBy(left.current - next, 0);
    left.current = next || 0.01;
  }, [preview]);
  const line = "var(--ui-resize-handle-size)";
  const columns = [
    ...(preview ? [] : [`${panels.left.size}px`, line]),
    "minmax(240px, 1fr)",
    ...(preview ? [] : [line, `${panels.right.size}px`]),
    ...(aside ? [line, `${panels.aside.size}px`] : []),
  ];
  return (
    <div className="studio" data-mode={preview ? "preview" : "design"}>
      <Toolbar />
      <div
        className="workspace"
        style={{ gridTemplateColumns: columns.join(" ") }}
      >
        {!preview && (
          <>
            <Slot slot="left" label="Layers and components" />
            <PanelHandle slot="left" label="Resize left panel" />
          </>
        )}
        <main
          className="center"
          style={{
            gridTemplateRows: bottom
              ? `minmax(120px, 1fr) ${line} ${panels.bottom.size}px`
              : "minmax(0, 1fr)",
          }}
        >
          <div className="canvas-area">
            <Canvas edit={edit} />
            <ProblemNotice />
            <ErrorNotice />
            <HolderBanner />
            <CanvasRunCard />
          </div>
          {bottom && (
            <>
              <PanelHandle slot="bottom" label="Resize bottom panel" />
              <Slot slot="bottom" label="Bottom panel" />
            </>
          )}
        </main>
        {!preview && (
          <>
            <PanelHandle slot="right" label="Resize right panel" />
            <Slot slot="right" label="Properties" />
          </>
        )}
        {aside && (
          <>
            <PanelHandle slot="aside" label="Resize assistant panel" />
            <Slot slot="aside" label="Assistant" />
          </>
        )}
      </div>
      <StatusBar />
      <HelpDialog />
      <QuickInsert />
      <OpenDialog />
    </div>
  );
}
