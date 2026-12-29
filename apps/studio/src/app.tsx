import { useLayoutEffect, useRef } from "react";
import { ResizeHandle } from "@lesomnus/nox";
import { AwayNotice } from "./canvas/away-notice";
import { ClosedNotice } from "./canvas/closed-notice";
import { ComponentPath } from "./canvas/component-path";
import { AskBox } from "./agent/ask-box";
import { HolderBanner } from "./agent/banner";
import { LostBanner } from "./agent/lost";
import { ChangeCard } from "./agent/change-card";
import { FollowChange } from "./agent/follow-change";
import { Canvas } from "./canvas/canvas";
import { ContextMenu } from "./canvas/context-menu";
import { AroundNotice } from "./canvas/around-notice";
import { NetworkNotice } from "./canvas/network-notice";
import { ProblemNotice } from "./canvas/problem-notice";
import { dom } from "./canvas/dom";
import { watchPopups } from "./canvas/focus";
import { StuckNotice } from "./history/stuck-notice";
import { panBy } from "./canvas/view";
import { QuickActions } from "./palette/quick-actions";
import { QuickInsert } from "./palette/quick-insert";
import { CANVAS_MIN, fitPanels, limits, LINE } from "./panels/fit";
import { SharedDialog } from "./inspector/shared";
import { SheetDialog } from "./inspector/sheet";
import { panelsIn, type PanelSlot } from "./panels/registry";
import { Dock, Slot } from "./panels/slot";
import { useWindowWidth } from "./panels/width";
import { setPanel, useStudio } from "./state/store";
import { HelpDialog } from "./toolbar/help-dialog";
import { handleShortcut, listenToClipboard } from "./toolbar/shortcuts";
import { LostNotice } from "./toolbar/lost-notice";
import { ErrorNotice, StatusBar } from "./toolbar/status-bar";
import { CreateComponentDialog } from "./toolbar/create-component";
import { ChangedFileDialog } from "./history/changed-file";
import { MakePropertyDialog } from "./toolbar/make-property";
import { NewScreenDialog } from "./toolbar/new-screen";
import { SetupDialog } from "./toolbar/setup-dialog";
import { StatesDialog } from "./toolbar/states-dialog";
import { OpenDialog } from "./toolbar/open-dialog";
import { Toolbar } from "./toolbar/toolbar";

/** The handle sits on the inner edge, so right and bottom panels grow backwards. */
function PanelHandle({
  slot,
  label,
  size,
  room = Infinity,
}: {
  slot: PanelSlot;
  label: string;
  /** How wide or high the panel is now, which can be less than what was chosen. */
  size: number;
  /** What the canvas can still give away. */
  room?: number;
}) {
  const { min, max: most, size: initial } = limits[slot];
  const max = Math.max(min, Math.min(most, size + room));
  const flip = slot === "left" ? 1 : -1;
  const place = useRef<HTMLDivElement>(null);
  // The handle would tell its own numbers, which are negative where it is flipped.
  useLayoutEffect(() => {
    const handle = place.current!.firstElementChild!;
    for (const [name, value] of Object.entries({ min, max, now: size }))
      handle.setAttribute(`aria-value${name}`, String(Math.round(value)));
  });
  return (
    <div ref={place} className="panel-handle">
      <ResizeHandle
        axis={slot === "bottom" ? "vertical" : "horizontal"}
        label={label}
        value={flip * size}
        min={Math.min(flip * min, flip * max)}
        max={Math.max(flip * min, flip * max)}
        onChange={(value) => setPanel(slot, { size: Math.round(flip * value) })}
        onReset={() => setPanel(slot, { size: initial })}
      />
    </div>
  );
}

export function Studio() {
  const panels = useStudio((s) => s.panels);
  const mode = useStudio((s) => s.mode);
  const bare = useStudio((s) => s.bare);
  // Neither leaves room for the panels on the sides.
  const preview = mode === "preview" || bare;
  const split = useStudio((s) => s.split);
  const width = useWindowWidth();
  const bottom = !bare && panels.bottom.open && panelsIn("bottom").length > 0;
  const assistant = !bare && panels.aside.open && panelsIn("aside").length > 0;
  const properties = !preview && panels.right.open;
  const sides = {
    left: !preview && panels.left.open ? panels.left.size : undefined,
    right: properties || assistant ? panels.right.size : undefined,
  };
  const wide = fitPanels(width, { ...sides, aside: panels.aside.size });
  // Otherwise both are tabs of one dock.
  const apart = split && assistant && properties && wide.aside !== undefined;
  const fitted = apart ? wide : fitPanels(width, sides);
  const room = Object.values(fitted).reduce<number>(
    (rest, size) => (size === undefined ? rest : rest - size - LINE),
    width - CANVAS_MIN,
  );
  // Before the first paint, so that no key is lost once Studio can be seen.
  useLayoutEffect(() => {
    window.addEventListener("keydown", handleShortcut);
    const forget = listenToClipboard();
    const unwatch = watchPopups();
    return () => {
      unwatch();
      window.removeEventListener("keydown", handleShortcut);
      forget();
    };
  }, []);
  // The frame stays where it is when the panels make room for the app.
  const origin = useRef<{ x: number; y: number }>(undefined);
  useLayoutEffect(() => {
    const next = dom.viewport?.getBoundingClientRect();
    const { current } = origin;
    if (next && current && (next.x !== current.x || next.y !== current.y))
      panBy(current.x - next.x, current.y - next.y);
    origin.current = next;
  }, [preview, bare, panels.left.open]);
  const line = "var(--ui-resize-handle-size)";
  const columns = [
    ...(fitted.left ? [`${fitted.left}px`, line] : []),
    "minmax(0, 1fr)",
    ...(fitted.right ? [line, `${fitted.right}px`] : []),
    ...(apart ? [line, `${fitted.aside}px`] : []),
  ];
  return (
    <div className="studio" data-mode={mode} data-bare={bare || undefined}>
      {!bare && <Toolbar />}
      <div
        className="workspace"
        style={{ gridTemplateColumns: columns.join(" ") }}
      >
        {fitted.left && (
          <>
            <Slot slot="left" label="Layers and components" />
            <PanelHandle
              slot="left"
              label="Resize left panel"
              size={fitted.left}
              room={room}
            />
          </>
        )}
        <main
          className="center"
          style={{
            gridTemplateRows: bottom
              ? `minmax(120px, 1fr) ${line} min(${panels.bottom.size}px, 55%)`
              : "minmax(0, 1fr)",
          }}
        >
          <div className="canvas-area">
            <Canvas />
            <div className="canvas-top">
              <ComponentPath />
              <AwayNotice />
              <NetworkNotice />
              <AroundNotice />
              <ClosedNotice />
              <StuckNotice />
              <ProblemNotice />
              <LostNotice />
              <HolderBanner />
              <LostBanner />
            </div>
            <ErrorNotice />
            <ChangeCard />
            <FollowChange />
            <AskBox />
          </div>
          {bottom && (
            <>
              <PanelHandle
                slot="bottom"
                label="Resize bottom panel"
                size={panels.bottom.size}
              />
              <Slot slot="bottom" label="Bottom panel" />
            </>
          )}
        </main>
        {fitted.right && (
          <>
            <PanelHandle
              slot="right"
              label="Resize right panel"
              size={fitted.right}
              room={room}
            />
            {apart ? (
              <Slot slot="right" label="Properties" />
            ) : (
              <Dock
                assistant={assistant}
                properties={!preview}
                splits={wide.aside !== undefined}
              />
            )}
          </>
        )}
        {apart && (
          <>
            <PanelHandle
              slot="aside"
              label="Resize assistant panel"
              size={fitted.aside!}
              room={room}
            />
            <Slot slot="aside" label="Assistant" />
          </>
        )}
      </div>
      {!bare && <StatusBar />}
      <HelpDialog />
      <SharedDialog />
      <SheetDialog />
      <QuickInsert />
      <QuickActions />
      <ContextMenu />
      <OpenDialog />
      <NewScreenDialog />
      <SetupDialog />
      <CreateComponentDialog />
      <MakePropertyDialog />
      <ChangedFileDialog />
      <StatesDialog />
    </div>
  );
}
