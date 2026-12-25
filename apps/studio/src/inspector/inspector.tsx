import { useMemo } from "react";
import { Button, ScrollArea } from "@lesomnus/nox";
import { AddIcon } from "@lesomnus/nox/icons/semantic";
import type { Layer } from "../../../../tooling/catalog";
import { fieldOf, insertTarget } from "../canvas/edits";
import { nodeOf, rectOf, useGeometry } from "../canvas/dom";
import { showCode } from "../code/reveal";
import { Glyph } from "../icons";
import { iconOf } from "../layers/layers";
import {
  activeLayer,
  layersOf,
  select,
  setMode,
  setState,
  useStudio,
} from "../state/store";
import { pathTo } from "../state/tree";
import { FrameWidth } from "../toolbar/frame-width";
import { AutoLayout } from "./auto-layout";
import { Field, LockedField, NumberField, usePreviewCleanup } from "./fields";
import { sectionOf, sections } from "./sections";
import "./inspector.css";

export function Inspector() {
  const active = useStudio(activeLayer);
  const design = useStudio((s) => s.mode === "design");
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
        <Properties key={active.id} layer={active} />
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
        <h2>{file}</h2>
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
  const values = useStudio((s) =>
    s.drag?.kind === "value"
      ? s.drag.values
      : s.pending?.id === layer.id
        ? s.pending.values
        : undefined,
  );
  return useMemo(
    () =>
      values
        ? {
            ...layer,
            fields: layer.fields.map((f) =>
              f.name in values ? { ...f, value: values[f.name] } : f,
            ),
          }
        : layer,
    [layer, values],
  );
}

function Properties({ layer: saved }: { layer: Layer }) {
  const layer = useLive(saved);
  usePreviewCleanup();
  useGeometry();
  const instance = useStudio((s) => s.instance);
  const layers = useStudio(layersOf);
  const node = nodeOf(layer.id, instance);
  const box = node && rectOf(node);
  const groups = useMemo(
    () =>
      sections
        .map((name) => ({
          name,
          fields: layer.fields.filter((f) => sectionOf(f) === name),
        }))
        .filter(({ fields }) => fields.length),
    [layer],
  );
  const parents = pathTo(layers, layer.id).slice(0, -1);
  const auto =
    !!fieldOf(layer, "direction") &&
    !!fieldOf(layer, "align") &&
    !!fieldOf(layer, "justify");
  const autoNames = ["direction", "align", "justify", "gap", "wrap"];
  return (
    <>
      <header className="inspector-title">
        <Glyph name={iconOf(layer)} />
        <h2>{layer.name}</h2>
        {insertTarget() === saved && (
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
      {groups.map(({ name, fields }) => {
        const pair = fields.filter(
          (f) => (f.name === "width" || f.name === "height") && !f.locked,
        );
        const offsets = fields.filter(
          (f) => (f.name === "x" || f.name === "y") && !f.locked,
        );
        const rest = fields.filter(
          (f) =>
            !pair.includes(f) &&
            !offsets.includes(f) &&
            !(auto && autoNames.includes(f.name)),
        );
        return (
          <section
            key={name}
            className="inspector-section"
            aria-label={auto && name === "Layout" ? "Auto layout" : name}
          >
            <h3>{auto && name === "Layout" ? "Auto layout" : name}</h3>
            {auto && name === "Layout" && <AutoLayout layer={layer} />}
            {rest
              .filter((f) => f.name === "anchor")
              .map((f) => (
                <Field key={f.name} layer={layer} field={f} />
              ))}
            {[pair, offsets].map(
              (set) =>
                set.length > 0 && (
                  <div className="field-pair" key={set[0].name}>
                    {set.map((f) => (
                      <NumberField
                        key={f.name}
                        layer={layer}
                        field={f}
                        prefix={f.name[0].toUpperCase()}
                        measured={
                          f.name === "width"
                            ? box?.width
                            : f.name === "height"
                              ? box?.height
                              : 0
                        }
                      />
                    ))}
                  </div>
                ),
            )}
            {rest
              .filter((f) => f.name !== "anchor")
              .map((f) =>
                f.locked ? (
                  <LockedField key={f.name} layer={layer} field={f} />
                ) : (
                  <Field key={f.name} layer={layer} field={f} />
                ),
              )}
          </section>
        );
      })}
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
          title="Show in the Code panel"
          onClick={() => showCode(layer.line)}
        >
          {file}:{layer.line}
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
