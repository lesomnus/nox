import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  FindBar,
  FindBarControls,
  FindBarIcon,
  FindBarInput,
  ScrollArea,
} from "@lesomnus/nox";
import { available, type Layer } from "../../../../tooling/catalog";
import { shiftLayer } from "../canvas/edits";
import { reveal } from "../canvas/view";
import { Glyph } from "../icons";
import {
  getState,
  hover,
  insert,
  isBusy,
  layersOf,
  move,
  restructure,
  select,
  setMode,
  setState,
  useStudio,
} from "../state/store";
import { childrenOf, parentOf, pathTo, subtreeEnd } from "../state/tree";
import "./layers.css";

const contentOf = (layer: Layer) =>
  layer.fields.find((f) => f.name === "content")?.value;

function Badges({ layer }: { layer: Layer }) {
  const locked = layer.fields.filter((f) => f.locked);
  if (!locked.length) return null;
  const repeated = locked.some((f) => f.locked === "Shared expression");
  const text = repeated
    ? "Repeated by code, so its properties are read-only"
    : `Set in code: ${locked.map((f) => f.name).join(", ")}`;
  return (
    <span className="layer-badge" role="img" aria-label={text} title={text}>
      <Glyph name={repeated ? "repeat" : "lock"} size={12} />
    </span>
  );
}

export function Layers() {
  const layers = useStudio(layersOf);
  const selected = useStudio((s) => s.selected);
  const hovered = useStudio((s) => s.hovered);
  const design = useStudio((s) => s.mode === "design");
  const staged = useStudio((s) => !!s.staged);
  const busy = useStudio(isBusy);
  const inserting = useStudio((s) =>
    s.drag?.kind === "insert" ? s.drag : undefined,
  );
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const [moving, setMoving] = useState<string>();
  const [over, setOver] = useState<string>();
  const [rowHeight, setRowHeight] = useState(0);
  const motion = useRef({ y: 0, direction: 0 });
  const list = useRef<HTMLDivElement>(null);

  const filter = query.trim().toLowerCase();
  const rows = useMemo(() => {
    if (filter) {
      const shown = new Set<string>();
      for (const layer of layers)
        if (
          `${layer.name} ${contentOf(layer) ?? ""}`
            .toLowerCase()
            .includes(filter)
        )
          for (const part of pathTo(layers, layer.id)) shown.add(part.id);
      return layers.filter((l) => shown.has(l.id));
    }
    const visible: Layer[] = [];
    for (let i = 0; i < layers.length; ) {
      visible.push(layers[i]);
      i = collapsed.has(layers[i].id) ? subtreeEnd(layers, i) : i + 1;
    }
    return visible;
  }, [layers, collapsed, filter]);

  // A layer picked on the canvas opens its ancestors and scrolls into view.
  useLayoutEffect(() => {
    const ancestors = pathTo(layersOf(getState()), selected).slice(0, -1);
    setCollapsed((before) =>
      ancestors.some((l) => before.has(l.id))
        ? new Set(
            [...before].filter((id) => !ancestors.some((l) => l.id === id)),
          )
        : before,
    );
  }, [selected]);
  useLayoutEffect(() => {
    list.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [selected, rows]);

  const toggle = (id: string, open?: boolean) =>
    setCollapsed((before) => {
      const next = new Set(before);
      if (open ?? before.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const choose = (id: string) => {
    setMode("design");
    select(id);
    reveal(id);
  };

  const source = rows.findIndex((l) => l.id === moving);
  const group = rows[source]?.reorderGroup;
  const canDrop = (index: number) =>
    design &&
    !busy &&
    !!group &&
    source !== index &&
    group === rows[index]?.reorderGroup;
  const target = rows.findIndex((l) => l.id === over);
  const destination = target >= 0 && canDrop(target) ? target : undefined;
  const after = destination !== undefined && source < destination;
  // A container and its descendants occupy a single slot in its parent.
  const slot =
    destination === undefined
      ? undefined
      : after
        ? subtreeEnd(rows, destination) - 1
        : destination - 1;
  function endMove() {
    setMoving(undefined);
    setOver(undefined);
  }
  function locateInsert(e: React.DragEvent) {
    const row = (e.target as Element).closest<HTMLElement>("[data-layer]");
    let layer = layers.find((l) => l.id === row?.dataset.layer);
    // Rows that cannot hold the component stand for their container.
    while (
      layer &&
      !(layer.container && available(layer.name).includes(inserting!.name))
    )
      layer = parentOf(layers, layer.id);
    if (layer) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
    if (layer?.id !== inserting!.parent)
      setState({ drag: { ...inserting!, parent: layer?.id, line: undefined } });
    return layer;
  }
  function locateDrop(e: React.DragEvent<HTMLDivElement>) {
    if (inserting) return void locateInsert(e);
    if (!moving) return;
    // Drag enter and drag over can repeat at the same point as rows animate.
    const pointer = motion.current;
    if (pointer.y !== e.clientY) {
      pointer.direction = Math.sign(e.clientY - pointer.y);
      pointer.y = e.clientY;
    }
    const target = e.target as Element;
    const row = target.closest<HTMLElement>("[data-layer]");
    let index = destination ?? -1;
    if (row) {
      index = rows.findIndex((l) => l.id === row.dataset.layer);
      // The move command uses the final sibling index. Crossing a row back
      // toward the source puts the gap on its near side in the original list.
      const step = pointer.direction;
      if (canDrop(index) && step === Math.sign(source - index)) {
        do {
          index += step;
        } while (rows[index].reorderGroup !== group);
      }
    } else if (target !== e.currentTarget && !target.closest(".layer-slot")) {
      index = -1;
    }
    if (!canDrop(index)) {
      setOver(undefined);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setOver(rows[index].id);
  }
  function keys(e: React.KeyboardEvent, layer: Layer, index: number) {
    if (e.ctrlKey || e.metaKey) return;
    const focus = (next?: Layer) => {
      if (!next) return;
      choose(next.id);
      list.current
        ?.querySelector<HTMLElement>(`[data-layer="${next.id}"]`)
        ?.focus();
    };
    const children = childrenOf(layers, layer.id);
    const open = !collapsed.has(layer.id);
    if (e.altKey) {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      shiftLayer(layer, e.key === "ArrowUp" ? -1 : 1);
    } else if (e.key === "ArrowDown") focus(rows[index + 1]);
    else if (e.key === "ArrowUp") focus(rows[index - 1]);
    else if (e.key === "Home") focus(rows[0]);
    else if (e.key === "End") focus(rows.at(-1));
    else if (e.key === "ArrowRight") {
      if (!children.length) return;
      if (open) focus(children[0]);
      else toggle(layer.id, true);
    } else if (e.key === "ArrowLeft") {
      if (children.length && open) toggle(layer.id, false);
      else focus(parentOf(layers, layer.id));
    } else if (e.key === "Enter" || e.key === " ") choose(layer.id);
    else if (e.key === "Escape") select("");
    else if (e.key === "Delete" || e.key === "Backspace")
      void restructure("remove", layer.id);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  const tabStop = rows.some((l) => l.id === selected) ? selected : rows[0]?.id;
  return (
    <div className="layers">
      <FindBar className="panel-search">
        <FindBarControls>
          <FindBarIcon />
          <FindBarInput
            type="search"
            aria-label="Search layers"
            placeholder="Search layers"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
            }}
          />
        </FindBarControls>
      </FindBar>
      <ScrollArea scrollbarLabel="Scroll layers">
        <div
          ref={list}
          role="tree"
          aria-label="Layers"
          className="layer-list"
          data-staged={staged}
          onPointerLeave={() => hover("")}
          onDragLeave={(e) => {
            if (
              e.relatedTarget instanceof Node &&
              e.currentTarget.contains(e.relatedTarget)
            )
              return;
            setOver(undefined);
            if (inserting)
              setState({ drag: { kind: "insert", name: inserting.name } });
          }}
          onDragOver={locateDrop}
          onDragEnter={locateDrop}
          onDrop={(e) => {
            if (inserting) {
              const parent = locateInsert(e);
              setState({ drag: undefined });
              if (parent) void insert(parent.id, inserting.name);
              return;
            }
            if (!moving || destination === undefined) return;
            e.preventDefault();
            endMove();
            void move(moving, rows[destination].id);
          }}
        >
          {rows.map((l, index) => {
            const parent = childrenOf(layers, l.id).length > 0;
            const open = !!filter || !collapsed.has(l.id);
            return (
              <Fragment key={l.id}>
                <div
                  role="treeitem"
                  className="layer"
                  data-layer={l.id}
                  data-moving={moving === l.id}
                  data-hovered={hovered === l.id}
                  data-drop-inside={inserting?.parent === l.id}
                  aria-level={l.depth + 1}
                  aria-selected={selected === l.id}
                  aria-expanded={parent ? open : undefined}
                  tabIndex={tabStop === l.id ? 0 : -1}
                  style={{ paddingLeft: 6 + l.depth * 14 }}
                  draggable={design && !busy && !filter && !!l.reorderGroup}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("application/x-nox-layer", l.id);
                    setRowHeight(
                      e.currentTarget.getBoundingClientRect().height,
                    );
                    motion.current = { y: e.clientY, direction: 0 };
                    setMoving(l.id);
                  }}
                  onDragEnd={endMove}
                  onPointerEnter={() => design && hover(l.id)}
                  onClick={() => choose(l.id)}
                  onKeyDown={(e) => keys(e, l, index)}
                >
                  <button
                    type="button"
                    tabIndex={-1}
                    className="layer-toggle"
                    aria-hidden={!parent}
                    aria-label={`${open ? "Collapse" : "Expand"} ${l.name}`}
                    data-open={open}
                    disabled={!parent}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle(l.id);
                    }}
                  >
                    {parent && <Glyph name="chevron" size={12} />}
                  </button>
                  <Glyph name={iconOf(l)} size={14} />
                  <span className="layer-name">{l.name}</span>
                  <span className="layer-text">{contentOf(l)}</span>
                  <Badges layer={l} />
                </div>
                <div
                  aria-hidden="true"
                  className="layer-slot"
                  data-drop={
                    slot === index ? (after ? "after" : "before") : undefined
                  }
                  style={{ height: slot === index ? rowHeight : 0 }}
                />
              </Fragment>
            );
          })}
        </div>
        {!rows.length && (
          <p className="panel-empty">
            {filter
              ? "No layers match."
              : "This screen has no Nox components yet."}
          </p>
        )}
      </ScrollArea>
    </div>
  );
}

/** Stacks show the direction they lay out their children in. */
export const iconOf = (layer: Layer) =>
  layer.name === "Stack" &&
  layer.fields.find((f) => f.name === "direction")?.value === "row"
    ? "StackRow"
    : layer.name;
