import { useMemo, useState } from "react";
import {
  FindBar,
  FindBarControls,
  FindBarIcon,
  FindBarInput,
  ScrollArea,
} from "@lesomnus/nox";
import { insertAtSelection, insertTarget } from "../canvas/edits";
import { Glyph } from "../icons";
import {
  lockedBy,
  lendOpened,
  notify,
  setMode,
  setState,
  useStudio,
  nameOfLayer,
} from "../state/store";
import { homeless } from "../state/nesting";
import { useApp, usesNox } from "../state/app";
import { isOfNox, items, NEEDS_NOX, search } from "./components";
import "./palette.css";

/** Components to drag onto the canvas or the layer tree. */
export function Palette() {
  const [query, setQuery] = useState("");
  const target = useStudio(() => insertTarget(usesNox() ? "Text" : "p"));
  const layers = useStudio((s) => s.model.layers);
  const locked = useStudio(lockedBy);
  const app = useApp();
  const found = search(query);
  const groups = [...new Set(found.map((item) => item.category))];
  // Items that nothing on this screen can hold cannot be dropped yet.
  const blocked = useMemo(
    () =>
      new Map(
        items().map(({ name, problem }) => [
          name,
          problem ?? homeless(layers, name),
        ]),
      ),
    [layers, app],
  );
  // Said once, above the first of them.
  const needy = app.withoutNox && found.find(isOfNox)?.category;
  return (
    <div className="palette">
      <FindBar className="panel-search">
        <FindBarControls>
          <FindBarIcon />
          <FindBarInput
            type="search"
            aria-label="Search components"
            placeholder="Search components"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
            }}
          />
        </FindBarControls>
      </FindBar>
      <ScrollArea scrollbarLabel="Scroll components">
        <p className="palette-hint">
          Drag onto the canvas, or click to add to{" "}
          <strong>
            {target
              ? nameOfLayer(target)
              : layers.length
                ? "a container"
                : "this screen"}
          </strong>
          .
        </p>
        {app.reading && (
          <p className="palette-hint" role="status">
            {app.project.components.length
              ? "Reading what changed in the components of this project…"
              : "Reading the types of this project. Its components appear here in a moment…"}
          </p>
        )}
        {groups.map((group) => (
          <section key={group} className="palette-group" aria-label={group}>
            {group === needy && (
              <p className="palette-hint" role="note">
                {NEEDS_NOX}
              </p>
            )}
            <h3>{group}</h3>
            <div>
              {found
                .filter((item) => item.category === group)
                .map(({ name, label, component, description }) => {
                  const problem = locked ?? blocked.get(name);
                  return (
                    <button
                      key={name}
                      type="button"
                      className="palette-item"
                      data-nox-focus-ring=""
                      aria-label={`Insert ${label}`}
                      aria-disabled={!!problem}
                      title={problem ?? description ?? component}
                      draggable={!problem}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = "copy";
                        e.dataTransfer.setData(
                          "application/x-nox-component",
                          name,
                        );
                        setMode("design");
                        setState({ drag: { kind: "insert", name } });
                      }}
                      onDragEnd={() => {
                        setState({ drag: undefined });
                        lendOpened();
                      }}
                      onClick={() => {
                        if (problem) return notify(problem);
                        setMode("design");
                        insertAtSelection(name);
                      }}
                    >
                      <Glyph name={name} size={18} />
                      <span>{label}</span>
                    </button>
                  );
                })}
            </div>
          </section>
        ))}
        {!found.length && <p className="panel-empty">No components match.</p>}
      </ScrollArea>
    </div>
  );
}
