import {
  ActionMenu,
  Button,
  PageToolbar,
  SegmentedControl,
  useTheme,
} from "@lesomnus/nox";
import { AddIcon } from "@lesomnus/nox/icons/semantic";
import { zoomStep, zoomTo, zoomToFit, zoomToSelection } from "../canvas/view";
import { Glyph } from "../icons";
import { panelsIn } from "../panels/registry";
import {
  canRedo,
  canUndo,
  isLocked,
  openInsert,
  redo,
  setMode,
  setPanel,
  setState,
  undo,
  useStudio,
} from "../state/store";
import { toggleAssistant } from "../agent/state";
import { EditorBadge } from "../history/lease";
import { showPanel } from "../panels/slot";
import { useWindowWidth } from "../panels/width";
import { useDisconnected } from "./connection";
import { FrameWidth, presets, toggleCompare } from "./frame-width";
import { ScreenMenu } from "./screen-menu";
import { mod } from "./shortcuts";
import "./toolbar.css";

function IconButton({
  icon,
  label,
  shortcut,
  ...props
}: {
  icon: string;
  label: string;
  shortcut?: string;
} & React.ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      className="icon-button"
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      {...props}
    >
      <Glyph name={icon} />
    </Button>
  );
}

function ZoomMenu() {
  const zoom = useStudio((s) => s.view.zoom);
  const selected = useStudio((s) => !!s.selected);
  const rulers = useStudio((s) => s.rulers);
  return (
    <ActionMenu
      label={`Zoom ${Math.round(zoom * 100)}%`}
      triggerClassName="zoom"
      triggerContent={<>{Math.round(zoom * 100)}%</>}
      items={[
        { label: "Zoom in", shortcut: [mod, "+"], run: () => zoomStep(1) },
        { label: "Zoom out", shortcut: [mod, "-"], run: () => zoomStep(-1) },
        { label: "Zoom to 100%", shortcut: [mod, "0"], run: () => zoomTo(1) },
        { label: "Fit all", shortcut: ["⇧", "1"], run: zoomToFit },
        {
          label: "Zoom to selection",
          shortcut: ["⇧", "2"],
          disabled: !selected,
          run: zoomToSelection,
        },
        {
          label: "Rulers",
          shortcut: ["⇧", "R"],
          checked: rulers,
          run: () => setState({ rulers: !rulers }),
        },
      ]}
    />
  );
}

/** What has no room in the toolbar of a narrow window. */
function MoreMenu({ widths }: { widths: boolean }) {
  const width = useStudio((s) => s.frameWidth);
  const several = useStudio((s) => s.frames.length > 1);
  const { theme, setPreference } = useTheme();
  return (
    <ActionMenu
      label="More tools"
      triggerClassName="icon-button"
      groups={[
        ...(widths
          ? [
              {
                label: "Frame width",
                items: [
                  ...presets.map((value) => ({
                    label: `${value} px`,
                    checked: value === width,
                    run: () => setState({ frameWidth: value }),
                  })),
                  {
                    label: "Compare widths",
                    checked: several,
                    run: toggleCompare,
                  },
                ],
              },
            ]
          : []),
        {
          label: "Studio",
          items: [
            {
              label: "Quick actions",
              shortcut: [mod, "/"],
              run: () => setState({ dialog: "actions" }),
            },
            {
              label: theme === "dark" ? "Use light theme" : "Use dark theme",
              run: () =>
                void setPreference(theme === "dark" ? "light" : "dark"),
            },
            {
              label: "Keyboard shortcuts",
              shortcut: "?",
              run: () => setState({ dialog: "help" }),
            },
          ],
        },
      ]}
    />
  );
}

export function Toolbar() {
  const width = useWindowWidth();
  const roomy = width >= 1240;
  const left = useStudio((s) => s.panels.left.open);
  const right = useStudio((s) => s.panels.right.open || s.panels.aside.open);
  const mode = useStudio((s) => s.mode);
  const lost = useDisconnected();
  const locked = useStudio(isLocked) || lost;
  const undoable = useStudio(canUndo) && !locked;
  const redoable = useStudio(canRedo) && !locked;
  const aside = useStudio((s) => s.panels.aside.open);
  const { theme, setPreference } = useTheme();
  const assistants = panelsIn("aside");
  const design = mode === "design";
  const passing = useStudio((s) => s.passing);
  return (
    <PageToolbar
      className="studio-top"
      role="toolbar"
      aria-label="Studio"
      center={
        <div className="studio-mode" data-passing={passing || undefined}>
          <SegmentedControl
            label="Editor mode"
            size="compact"
            value={mode}
            options={[
              {
                value: "design",
                label: "Design",
                display: (
                  <>
                    <Glyph name="cursor" size={14} /> <span>Design</span>
                  </>
                ),
              },
              {
                value: "preview",
                label: "Preview",
                display: (
                  <>
                    <Glyph name="play" size={14} /> <span>Preview</span>
                  </>
                ),
              },
            ]}
            onChange={(value) =>
              setMode(value === "preview" ? "preview" : "design")
            }
          />
        </div>
      }
      actions={
        <>
          {width >= 980 && <FrameWidth plain={!roomy} />}
          <span className="divide" />
          <ZoomMenu />
          <span className="divide" />
          {!roomy && <MoreMenu widths />}
          {roomy && (
            <>
              <IconButton
                icon={theme === "dark" ? "sun" : "moon"}
                label={theme === "dark" ? "Use light theme" : "Use dark theme"}
                onClick={() =>
                  void setPreference(theme === "dark" ? "light" : "dark")
                }
              />
              <IconButton
                icon="search"
                label="Quick actions"
                shortcut={`${mod}+/`}
                onClick={() => setState({ dialog: "actions" })}
              />
              <IconButton
                icon="help"
                label="Keyboard shortcuts"
                shortcut="?"
                onClick={() => setState({ dialog: "help" })}
              />
            </>
          )}
          {design && !right && (
            <IconButton
              icon="panelRight"
              label="Show right panel"
              onClick={() => showPanel({ id: "design", slot: "right" })}
            />
          )}
          {assistants.length > 0 && (
            <Button
              type="button"
              variant="solid"
              className="aside-toggle"
              aria-pressed={aside}
              title={`${assistants[0].title} (${mod}+J)`}
              onClick={() =>
                aside ? setPanel("aside", { open: false }) : toggleAssistant()
              }
            >
              {assistants[0].icon}
              {assistants[0].title}
            </Button>
          )}
        </>
      }
    >
      {design && !left && (
        <IconButton
          icon="panelLeft"
          label="Show left panel"
          onClick={() => setPanel("left", { open: true })}
        />
      )}
      <div className="studio-brand">
        <b aria-hidden="true">N</b>
        <span>Studio</span>
      </div>
      <span className="divide" />
      <ScreenMenu />
      <EditorBadge />
      <Button
        type="button"
        className="insert"
        disabled={!design || locked}
        aria-label="Insert"
        title="Insert component (/)"
        onClick={() => openInsert()}
      >
        <AddIcon />
        <span>Insert</span>
      </Button>
      <IconButton
        icon="undo"
        label="Undo"
        shortcut={`${mod}+Z`}
        disabled={!undoable}
        onClick={() => void undo()}
      />
      <IconButton
        icon="redo"
        label="Redo"
        shortcut={`${mod}+Shift+Z`}
        disabled={!redoable}
        onClick={() => void redo()}
      />
    </PageToolbar>
  );
}
