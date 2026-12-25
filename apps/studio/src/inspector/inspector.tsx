import { useMemo, useState } from "react";
import { ActionMenu, Button, ScrollArea } from "@lesomnus/nox";
import { AddIcon, MoreIcon } from "@lesomnus/nox/icons/semantic";
import type { Layer } from "../../../../tooling/catalog";
import { insertTarget } from "../canvas/edits";
import { layerActions } from "../state/actions";
import { nodeOf, rectOf, useGeometry } from "../canvas/dom";
import { showCode } from "../code/reveal";
import { Glyph } from "../icons";
import { iconOf } from "../layers/layers";
import {
  activeLayer,
  isLocked,
  isLoose,
  layersOf,
  nameOf,
  pendingValues,
  select,
  setMode,
  setState,
  useStudio,
} from "../state/store";
import { pathTo } from "../state/tree";
import { FrameWidth } from "../toolbar/frame-width";
import { AutoLayout } from "./auto-layout";
import { Field, NumberField, usePreviewCleanup } from "./fields";
import {
  isRare,
  labelOf,
  sectionOf,
  sections,
  type SectionName,
} from "./sections";
import "./inspector.css";

export function Inspector() {
  const active = useStudio(activeLayer);
  const design = useStudio((s) => s.mode === "design");
  // Stays open while the selection moves, to edit the same thing on many layers.
  const [more, setMore] = useState<readonly SectionName[]>([]);
  const toggle = (name: SectionName) =>
    setMore(
      more.includes(name) ? more.filter((n) => n !== name) : [...more, name],
    );
  return (
    <ScrollArea scrollbarLabel="Scroll properties" className="inspector">
      {!design ? (
        <div className="inspector-note">
          <p>
            You are using the running screen. Clicks and typing go to the app.
          </p>
          <Button
            type="button"
            variant="solid"
            onClick={() => setMode("design")}
          >
            Back to Design
          </Button>
        </div>
      ) : active ? (
        <Properties
          key={active.id}
          layer={active}
          more={more}
          onMore={toggle}
        />
      ) : (
        <ScreenProperties />
      )}
    </ScrollArea>
  );
}

function ScreenProperties() {
  const { file, layers } = useStudio((s) => s.model);
  return (
    <>
      <header className="inspector-title">
        <Glyph name="frame" />
        <h2 title={file}>{nameOf(file)}</h2>
        <small>{layers.length} layers</small>
      </header>
      <section className="inspector-section" aria-label="Frame">
        <h3>Frame width</h3>
        <FrameWidth />
        <p className="inspector-hint">
          Change the width, or drag the frame's right edge, to test how the
          screen responds. The file stays the same.
        </p>
      </section>
      <section className="inspector-section" aria-label="Getting started">
        <p className="inspector-hint">
          Select an element on the canvas to edit its properties. Double-click
          goes inside a container. Press <kbd>?</kbd> for all shortcuts.
        </p>
      </section>
    </>
  );
}

/** Show values while they are dragged on the canvas or being written. */
function useLive(layer: Layer) {
  const overlay = useStudio((s) => s.edit.overlay);
  return useMemo(() => {
    const values = pendingValues(overlay, layer.id);
    if (!Object.keys(values).length) return layer;
    return {
      ...layer,
      fields: layer.fields.map((f) =>
        f.name in values ? { ...f, value: values[f.name] } : f,
      ),
    };
  }, [layer, overlay]);
}

const autoNames = [
  "direction",
  "align",
  "justify",
  "gap",
  "wrap",
  "rowGap",
  "columnGap",
];
function Properties({
  layer: saved,
  more,
  onMore,
}: {
  layer: Layer;
  more: readonly SectionName[];
  onMore: (name: SectionName) => void;
}) {
  const layer = useLive(saved);
  usePreviewCleanup();
  useGeometry();
  const instance = useStudio((s) => s.instance);
  const layers = useStudio(layersOf);
  const node = nodeOf(layer.id, instance);
  const box = node && rectOf(node);
  const measured: Record<string, number | undefined> = {
    width: box?.width,
    height: box?.height,
  };
  const parents = pathTo(layers, layer.id).slice(0, -1);
  const auto = layer.name === "Stack";
  const loose = isLoose(saved);
  const locked = useStudio(isLocked);
  return (
    <>
      <header className="inspector-title">
        <Glyph name={iconOf(layer)} />
        <h2>{layer.name}</h2>
        {insertTarget() === saved && !locked && (
          <Button
            type="button"
            className="icon-button"
            aria-label={`Insert into ${layer.name}`}
            title="Insert component (/)"
            onClick={() => setState({ dialog: "insert" })}
          >
            <AddIcon />
          </Button>
        )}
        <ActionMenu
          label="Layer actions"
          triggerClassName="icon-button"
          triggerContent={<MoreIcon />}
          items={layerActions(saved)}
          status={loose ? undefined : "Code decides where this layer appears."}
        />
      </header>
      {parents.length > 0 && (
        <nav className="inspector-path" aria-label="Parent layers">
          {parents.map((parent) => (
            <button
              key={parent.id}
              type="button"
              data-nox-focus-ring=""
              onClick={() => select(parent.id)}
            >
              {parent.name}
            </button>
          ))}
        </nav>
      )}
      {/* The values stay readable while somebody else has the file. */}
      <fieldset className="inspector-fields" disabled={locked}>
        {sections.map((name) => {
          const own = layer.fields.filter(
            (f) =>
              sectionOf(layer, f) === name &&
              (f.kind !== "breakpoints" || f.locked),
          );
          const open = more.includes(name);
          const hidden = own.filter(
            (f) =>
              isRare(layer, f) &&
              // Shown with the rest of the auto layout controls.
              !(auto && autoNames.includes(f.name) && !/Gap/.test(f.name)),
          );
          const shown = own.filter(
            (f) => !(auto && autoNames.includes(f.name) && !hidden.includes(f)),
          );
          const visible = shown.filter((f) => open || !hidden.includes(f));
          const autoSection = auto && name === "Layout";
          if (!own.length) return null;
          const offsets = visible.filter(
            (f) => (f.name === "x" || f.name === "y") && !f.locked,
          );
          const label = autoSection ? "Auto layout" : name;
          return (
            <section
              key={name}
              className="inspector-section"
              aria-label={label}
            >
              <h3>
                {label}
                {hidden.length > 0 && (
                  <button
                    type="button"
                    className="more"
                    data-nox-focus-ring=""
                    aria-expanded={open}
                    aria-label={`${open ? "Fewer" : "More"} ${label.toLowerCase()} properties`}
                    title={hidden.map((f) => labelOf(f.name)).join(", ")}
                    onClick={() => onMore(name)}
                  >
                    {open ? "Less" : "More"}
                  </button>
                )}
              </h3>
              {autoSection && <AutoLayout layer={layer} />}
              {visible
                .filter((f) => !offsets.includes(f) && f.name !== "below")
                .map((f) => (
                  <Field
                    key={f.name}
                    layer={layer}
                    field={f}
                    measured={measured[f.name]}
                  />
                ))}
              {offsets.length > 0 && (
                <div className="field-pair">
                  {offsets.map((f) => (
                    <NumberField
                      key={f.name}
                      layer={layer}
                      field={f}
                      prefix={f.name.toUpperCase()}
                      measured={0}
                    />
                  ))}
                </div>
              )}
              {visible
                .filter((f) => f.name === "below")
                .map((f) => (
                  <Field key={f.name} layer={layer} field={f} />
                ))}
            </section>
          );
        })}
      </fieldset>
      {!layer.fields.length && (
        <section className="inspector-section">
          <p className="inspector-hint">
            {layer.name} has no properties to edit here.
          </p>
        </section>
      )}
      <Source layer={layer} />
    </>
  );
}

function Source({ layer }: { layer: Layer }) {
  const file = useStudio((s) => s.model.file);
  return (
    <section className="inspector-section source" aria-label="Source">
      <h3>
        Source
        <button
          type="button"
          data-nox-focus-ring=""
          title={`${file}. Show in the Code panel`}
          onClick={() => showCode(layer.line)}
        >
          {nameOf(file)}:{layer.line}
        </button>
      </h3>
      <pre>{dedent(layer.opening)}</pre>
    </section>
  );
}

/** The opening tag starts mid-line, so only its later lines are indented. */
function dedent(text: string) {
  const [first, ...rest] = text.split("\n");
  const indent = Math.min(...rest.map((line) => line.search(/\S|$/)));
  return [first, ...rest.map((line) => line.slice(indent))].join("\n");
}
