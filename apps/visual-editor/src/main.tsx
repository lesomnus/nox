import {
  useLayoutEffect,
  useState,
  useRef,
  useEffect,
  type ComponentType,
} from "react";
import { createRoot } from "react-dom/client";
import "@lesomnus/nox/styles.css";
import * as initial from "@screen";
import { available, type Command, type Model } from "../../../tooling/catalog";
import { Control, type EditorActions } from "./inspector";
import "./studio.css";

type ScreenModule = { default: ComponentType; __nox: Model };
type History = { undo: boolean; redo: boolean; revision: string };
const glyph: Record<string, string> = {
  Layer: "▱",
  LayerItem: "▰",
  Image: "◩",
  AspectRatio: "▭",
  Stack: "☰",
  Box: "□",
  Text: "T",
  Grid: "⊞",
  GridItem: "□",
  Button: "▭",
  Divider: "—",
  Spacer: "↔",
  Section: "▤",
};
const px: Record<string, string> = {
  gap: "gap",
  padding: "padding",
  width: "width",
  height: "height",
  radius: "border-radius",
};

function Studio({ screen }: { screen: ScreenModule }) {
  const {
    default: Screen,
    __nox: { layers, revision, file },
  } = screen;
  const [selected, select] = useState("");
  const active = layers.find((l) => l.id === selected) ?? layers[0];
  const [mode, setMode] = useState<"Design" | "Preview">("Design");
  const design = mode === "Design";
  const [history, setHistory] = useState<History>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const stage = useRef<HTMLDivElement>(null);
  const art = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    x: number;
    width: number;
    revision: string;
    id: string;
    scale: number;
  } | null>(null);
  const undo = history?.revision === revision && history.undo;
  const redo = history?.revision === revision && history.redo;

  async function send(command: Command) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/__nox/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(command),
      });
      if (!response.ok) throw new Error(await response.text());
      setHistory(await response.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Edit failed");
    } finally {
      setBusy(false);
    }
  }
  const save: EditorActions["save"] = (name, value, at) =>
    void send({ type: "set", id: active.id, name, value, revision: at });
  function target() {
    return art.current?.querySelector<HTMLElement>(
      `[data-nox-node="${active?.id}"]`,
    );
  }
  const restore = useRef<(() => void) | null>(null);
  const preview: EditorActions["preview"] = (name, value) => {
    restore.current?.();
    restore.current = null;
    const node = target();
    if (!node || value === null) return;
    const prop =
      px[name] ??
      (
        {
          columns: "grid-template-columns",
          span: "grid-column",
          rowSpan: "grid-row",
        } as Record<string, string>
      )[name];
    if (!prop) return;
    const before = node.style.getPropertyValue(prop);
    node.style.setProperty(
      prop,
      px[name]
        ? value + "px"
        : name === "columns"
          ? `repeat(${value},minmax(0,1fr))`
          : `span ${value}`,
    );
    restore.current = () => node.style.setProperty(prop, before);
  };
  useLayoutEffect(() => {
    const el = target(),
      parent = stage.current,
      outline = frame.current;
    if (!outline) return;
    outline.hidden = !el;
    if (!el || !parent || !design) return;
    const reposition = () => {
      const r = el.getBoundingClientRect(),
        p = parent.getBoundingClientRect();
      Object.assign(outline.style, {
        left: r.left - p.left + parent.scrollLeft + "px",
        top: r.top - p.top + parent.scrollTop + "px",
        width: r.width + "px",
        height: r.height + "px",
      });
      outline.dataset.size = Math.round(r.width) + " × " + Math.round(r.height);
    };
    reposition();
    const observer = new ResizeObserver(reposition);
    observer.observe(parent);
    art.current
      ?.querySelectorAll("[data-nox-node]")
      .forEach((n) => observer.observe(n));
    return () => {
      observer.disconnect();
      restore.current?.();
      restore.current = null;
    };
  }, [active, design, Screen]);

  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (e.key === "Escape" && drag.current) {
        drag.current = null;
        preview("width", null);
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "z" &&
        !(e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault();
        if (e.shiftKey ? redo : undo)
          void send({ revision, type: e.shiftKey ? "redo" : "undo" });
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  const width = active?.fields.find((f) => f.name === "width");
  return (
    <div className="studio">
      <header className="top">
        <strong>
          <b aria-hidden="true">N</b>Nox <span>Studio</span>
        </strong>
        <div className="modes">
          {(["Design", "Preview"] as const).map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
            >
              {m}
            </button>
          ))}
        </div>
        <div className="history">
          <button
            aria-label="Undo"
            title="Undo"
            disabled={busy || !undo}
            onClick={() => send({ revision, type: "undo" })}
          >
            ↶
          </button>
          <button
            aria-label="Redo"
            title="Redo"
            disabled={busy || !redo}
            onClick={() => send({ revision, type: "redo" })}
          >
            ↷
          </button>
        </div>
      </header>
      <aside className="tree">
        <div className="layers-title">
          <h2>Layers</h2>
          <select
            aria-label="Insert component"
            value=""
            title="Insert into selected container"
            disabled={!design || busy || !active?.container}
            onChange={(e) =>
              void send({
                type: "insert",
                id: active.id,
                name: e.target.value,
                revision,
              })
            }
          >
            <option value="" disabled>
              ＋ Add
            </option>
            {(active ? available(active.name) : []).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </div>
        <div className="filename">
          <span>◇</span>
          {file}
        </div>
        {layers.map((l) => (
          <button
            key={l.id}
            aria-pressed={active === l}
            style={{ paddingLeft: 12 + l.depth * 14 }}
            title={l.opening}
            draggable={design && !busy && l.depth > 0}
            onDragStart={(e) =>
              e.dataTransfer.setData(
                "application/x-nox-layer",
                JSON.stringify({ id: l.id, revision }),
              )
            }
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("application/x-nox-layer"))
                e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              const data = e.dataTransfer.getData("application/x-nox-layer");
              if (!data) return;
              const from = JSON.parse(data);
              if (from.id !== l.id)
                void send({
                  type: "move",
                  id: from.id,
                  to: l.id,
                  revision: from.revision,
                });
            }}
            onClick={() => {
              select(l.id);
              setMode("Design");
            }}
          >
            <span>{glyph[l.name]}</span>
            {l.name}
            <small className="caption">
              {l.fields.find((f) => f.name === "content")?.value}
            </small>
          </button>
        ))}
      </aside>
      <main ref={stage} className="stage">
        <div
          ref={art}
          className="art"
          onClickCapture={(e) => {
            if (!design) return;
            e.preventDefault();
            e.stopPropagation();
            const id = (e.target as Element).closest<HTMLElement>(
              "[data-nox-node]",
            )?.dataset.noxNode;
            if (id) select(id);
          }}
        >
          <Screen />
        </div>
        {design && active && (
          <div className="outline" ref={frame} data-label={active.name}>
            {width && !width.locked && (
              <button
                className="handle"
                aria-label="Resize width"
                onPointerDown={(e) => {
                  const element = target();
                  if (!element) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = {
                    id: active.id,
                    x: e.clientX,
                    width: element.getBoundingClientRect().width,
                    revision,
                    scale: element.parentElement === art.current ? 2 : 1,
                  };
                }}
                onPointerMove={(e) => {
                  const d = drag.current;
                  if (d && d.revision === revision)
                    preview(
                      "width",
                      Math.max(
                        1,
                        Math.round(d.width + d.scale * (e.clientX - d.x)),
                      ),
                    );
                }}
                onPointerUp={(e) => {
                  const d = drag.current;
                  drag.current = null;
                  preview("width", null);
                  if (d && d.id === active.id && d.x !== e.clientX)
                    save(
                      "width",
                      Math.max(
                        1,
                        Math.round(d.width + d.scale * (e.clientX - d.x)),
                      ),
                      d.revision,
                    );
                }}
                onPointerCancel={() => {
                  drag.current = null;
                  preview("width", null);
                }}
              />
            )}
          </div>
        )}
      </main>
      <aside className="inspector">
        <h2>Properties</h2>
        {active && (
          <>
            <div className="selected">
              <span>{glyph[active.name]}</span>
              {active.name}
            </div>
            <fieldset disabled={!design || busy} key={active.id}>
              {active.fields.map((f) => (
                <Control
                  field={f}
                  key={f.name}
                  revision={revision}
                  save={save}
                  preview={preview}
                />
              ))}
              {!active.fields.length && <small>No editable properties</small>}
            </fieldset>
            <section className="source">
              <h2>
                Source <span>Ln {active.line}</span>
              </h2>
              <pre>{active.opening}</pre>
            </section>
          </>
        )}
      </aside>
      <footer className="status">
        <span>{file}</span>
        {error ? (
          <button role="alert" onClick={() => setError("")}>
            {error} ×
          </button>
        ) : (
          <span>
            {busy ? "Saving…" : design ? "Editing TSX" : "Interactive preview"}
          </span>
        )}
      </footer>
    </div>
  );
}
const root = createRoot(document.getElementById("root")!);
const render = (screen: ScreenModule) =>
  root.render(<Studio screen={screen} />);
render(initial);
if (import.meta.hot)
  import.meta.hot.accept("@screen", (next) => {
    if (next) render(next as unknown as ScreenModule);
  });
