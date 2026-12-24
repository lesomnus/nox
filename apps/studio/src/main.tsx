import {
  Fragment,
  useLayoutEffect,
  useState,
  useRef,
  useEffect,
  type ComponentType,
} from "react";
import { createRoot } from "react-dom/client";
import {
  ActionMenu,
  Box,
  Button,
  Divider,
  Form,
  Grid,
  PageToolbar,
  PanelItem,
  ScrollArea,
  Section,
  SectionHeading,
  SegmentedControl,
  Stack,
  Text,
} from "@lesomnus/nox";
import { AddIcon } from "@lesomnus/nox/icons/semantic";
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

// Layers are in depth-first order. Move the whole subtree to the visible gap.
function stageMove(
  base: Model["layers"],
  from: number,
  to: number,
  slot: number,
) {
  let end = from + 1;
  while (base[end]?.depth > base[from].depth) end++;
  const next = base.slice();
  const subtree = next.splice(from, end - from);
  next.splice(slot + 1 - (from < to ? subtree.length : 0), 0, ...subtree);
  return { base, next, from: base[from].id, to: base[to].id, after: from < to };
}

function Studio({ screen }: { screen: ScreenModule }) {
  const {
    default: Screen,
    __nox: { layers: savedLayers, revision, file },
  } = screen;
  const [selected, select] = useState("");
  const [pending, setPending] = useState<ReturnType<typeof stageMove>>();
  const staged = pending?.base === savedLayers ? pending : undefined;
  const layers = staged?.next ?? savedLayers;
  const active = layers.find((l) => l.id === selected) ?? layers[0];
  const [mode, setMode] = useState<"Design" | "Preview">("Design");
  const design = mode === "Design";
  const [history, setHistory] = useState<History>();
  const [sending, setSending] = useState(false);
  const busy = sending || !!staged;
  const [moving, setMoving] = useState<Model["layers"][number]>();
  const [rowHeight, setRowHeight] = useState(0);
  const [over, setOver] = useState<number>();
  const motion = useRef({ y: 0, direction: 0 });
  const sourceIndex = moving ? layers.indexOf(moving) : -1;
  const canDrop = (index: number) =>
    design &&
    !busy &&
    sourceIndex >= 0 &&
    sourceIndex !== index &&
    moving?.reorderGroup &&
    moving.reorderGroup === layers[index].reorderGroup;
  function endMove() {
    setMoving(undefined);
    setOver(undefined);
  }
  const destination = over !== undefined && canDrop(over) ? over : undefined;
  const after = destination !== undefined && sourceIndex < destination;
  // A container and its descendants occupy a single slot in its parent.
  let marker = destination;
  if (after && moving && marker !== undefined) {
    while (layers[marker + 1]?.depth > moving.depth) marker++;
  }
  const slot = marker === undefined ? undefined : after ? marker : marker - 1;
  function locateDrop(e: React.DragEvent<HTMLDivElement>) {
    if (!moving) return;
    // Drag enter and drag over can repeat at the same point as rows animate.
    const pointer = motion.current;
    if (pointer.y !== e.clientY) {
      pointer.direction = Math.sign(e.clientY - pointer.y);
      pointer.y = e.clientY;
    }
    const target = e.target as Element;
    const row = target.closest<HTMLElement>("[data-layer-index]");
    let index = destination;
    if (row) {
      index = Number(row.dataset.layerIndex);
      // The move command uses the final sibling index. Crossing a row back
      // toward the source puts the gap on its near side in the original list.
      const step = pointer.direction;
      if (canDrop(index) && step === Math.sign(sourceIndex - index)) {
        do {
          index += step;
        } while (layers[index].reorderGroup !== moving.reorderGroup);
      }
    } else if (target !== e.currentTarget && !target.closest(".layer-slot")) {
      index = undefined;
    }
    if (index === undefined || !canDrop(index)) {
      setOver(undefined);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setOver(index);
  }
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
    setSending(true);
    setError("");
    try {
      const response = await fetch("/__nox/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(command),
      });
      if (!response.ok) throw new Error(await response.text());
      const result: History = await response.json();
      setHistory(result);
      // Identical siblings can swap without changing the file or triggering HMR.
      if (command.type === "move" && result.revision === command.revision)
        setPending(undefined);
    } catch (e) {
      if (command.type === "move") setPending(undefined);
      setError(e instanceof Error ? e.message : "Edit failed");
    } finally {
      setSending(false);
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
  // Vite can deliver the new screen before the POST response. Never replay
  // the pending move on a fresh module. Node IDs follow source positions.
  useLayoutEffect(() => {
    if (!pending || staged) return;
    const index = pending.next.findIndex((l) => l.id === selected);
    if (index >= 0 && savedLayers.length === pending.next.length)
      select(savedLayers[index].id);
    setPending(undefined);
  }, [pending, staged, savedLayers, selected]);

  useLayoutEffect(() => {
    if (!staged) return;
    const find = (id: string) =>
      art.current?.querySelector<HTMLElement>(`[data-nox-node="${id}"]`);
    const node = find(staged.from);
    const to = find(staged.to);
    const parent = node?.parentNode;
    if (!node || !to || !parent || parent !== to.parentNode) return;
    const originalNext = node.nextSibling;
    parent.insertBefore(node, staged.after ? to.nextSibling : to);
    return () => {
      if (
        node.parentNode === parent &&
        (!originalNext || originalNext.parentNode === parent)
      )
        parent.insertBefore(node, originalNext);
    };
  }, [staged]);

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
  }, [active, design, Screen, staged]);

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
    <Grid
      className="studio"
      columns="224px minmax(0,1fr) 264px"
      height="100dvh"
      minWidth={720}
    >
      <PageToolbar
        className="studio-top"
        center={
          <Stack align="center">
            <SegmentedControl
              label="Editor mode"
              value={mode}
              options={["Design", "Preview"].map((value) => ({
                value,
                label: value,
              }))}
              onChange={(value) =>
                setMode(value === "Preview" ? "Preview" : "Design")
              }
            />
          </Stack>
        }
        actions={
          <>
            <Button
              type="button"
              variant="toolbar"
              aria-label="Undo"
              title="Undo"
              disabled={busy || !undo}
              onClick={() => void send({ revision, type: "undo" })}
            >
              ↶
            </Button>
            <Button
              type="button"
              variant="toolbar"
              aria-label="Redo"
              title="Redo"
              disabled={busy || !redo}
              onClick={() => void send({ revision, type: "redo" })}
            >
              ↷
            </Button>
          </>
        }
      >
        <Stack direction="row" align="center" gap="xs" className="studio-brand">
          <b aria-hidden="true">N</b>
          <Text as="strong">Nox</Text>
          <Text variant="muted">Studio</Text>
        </Stack>
      </PageToolbar>
      <Section aria-label="Layers" className="studio-pane tree">
        <SectionHeading
          title="Layers"
          actions={
            <ActionMenu
              label="Insert component"
              triggerContent={
                <>
                  <AddIcon />
                  Add
                </>
              }
              disabled={!design || busy || !active?.container}
              disabledReason="Select a container in Design mode"
              items={(active ? available(active.name) : []).map((name) => ({
                label: name,
                run: () =>
                  send({ type: "insert", id: active.id, name, revision }),
              }))}
            />
          }
        />
        <ScrollArea scrollbarLabel="Scroll layers">
          <Stack
            className="layer-list"
            data-staged={!!staged}
            onDragLeave={(e) => {
              if (
                e.relatedTarget instanceof Node &&
                e.currentTarget.contains(e.relatedTarget)
              )
                return;
              setOver(undefined);
            }}
            onDragOver={locateDrop}
            onDragEnter={locateDrop}
            onDrop={(e) => {
              if (!moving || destination === undefined || slot === undefined)
                return;
              e.preventDefault();
              setPending(stageMove(layers, sourceIndex, destination, slot));
              endMove();
              void send({
                type: "move",
                id: moving.id,
                to: layers[destination].id,
                revision,
              });
            }}
          >
            <Stack direction="row" align="center" gap="sm" padding="sm">
              <Text variant="muted">◇</Text>
              <Text truncate>{file}</Text>
            </Stack>
            {layers.map((l, index) => (
              <Fragment key={l.id}>
                <PanelItem
                  type="button"
                  data-layer-index={index}
                  data-moving={moving === l}
                  aria-pressed={active === l}
                  style={{ paddingLeft: 12 + l.depth * 14 }}
                  title={l.opening}
                  draggable={design && !busy && !!l.reorderGroup}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("application/x-nox-layer", l.id);
                    setRowHeight(
                      e.currentTarget.getBoundingClientRect().height,
                    );
                    motion.current = { y: e.clientY, direction: 0 };
                    setMoving(l);
                  }}
                  onDragEnd={endMove}
                  onClick={() => {
                    select(l.id);
                    setMode("Design");
                  }}
                >
                  <Text className="glyph" variant="mono" aria-hidden="true">
                    {glyph[l.name]}
                  </Text>
                  {l.name}
                  <Text as="small" truncate variant="muted">
                    {l.fields.find((f) => f.name === "content")?.value}
                  </Text>
                </PanelItem>
                <Box
                  aria-hidden="true"
                  className="layer-slot"
                  data-drop={
                    slot === index ? (after ? "after" : "before") : undefined
                  }
                  height={slot === index ? rowHeight : 0}
                />
              </Fragment>
            ))}
          </Stack>
        </ScrollArea>
      </Section>
      <ScrollArea
        role="main"
        className="studio-canvas"
        horizontalScrollbar
        scrollbarLabel="Scroll canvas"
        horizontalScrollbarLabel="Scroll canvas horizontally"
        contentClassName="canvas-content"
      >
        <Box ref={stage} className="stage" padding={48}>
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
                <Button
                  type="button"
                  effect="none"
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
        </Box>
      </ScrollArea>
      <Section className="studio-pane inspector" aria-label="Properties">
        <SectionHeading title="Properties" />
        <ScrollArea scrollbarLabel="Scroll properties">
          {active && (
            <>
              <Stack
                direction="row"
                align="center"
                gap="sm"
                className="selected"
              >
                <Text variant="mono" aria-hidden="true">
                  {glyph[active.name]}
                </Text>
                {active.name}
              </Stack>
              <Divider decorative />
              <Form
                as="fieldset"
                columns={1}
                disabled={!design || busy}
                key={active.id}
              >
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
              </Form>
              <Divider decorative />
              <Section className="source">
                <SectionHeading
                  title="Source"
                  actions={<Text variant="muted">Ln {active.line}</Text>}
                />
                <pre>{active.opening}</pre>
              </Section>
            </>
          )}
        </ScrollArea>
      </Section>
      <Stack
        direction="row"
        align="center"
        justify="space-between"
        className="studio-status"
      >
        <Text variant="muted">{file}</Text>
        {error ? (
          <Button type="button" role="alert" onClick={() => setError("")}>
            {error} ×
          </Button>
        ) : (
          <Text variant="muted">
            {busy ? "Saving…" : design ? "Editing TSX" : "Interactive preview"}
          </Text>
        )}
      </Stack>
    </Grid>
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
