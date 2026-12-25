import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  FindBar,
  FindBarControls,
  FindBarIcon,
  FindBarInput,
  ScrollArea,
} from "@lesomnus/nox";
import type { Layer } from "../../../../tooling/catalog";
import { nameOfGroup, shiftLayer } from "../canvas/edits";
import { reveal } from "../canvas/view";
import { openable } from "../frame/protocol";
import { Glyph } from "../icons";
import {
  dragEdit,
  getState,
  hover,
  insert,
  isLocked,
  isLoose,
  isSelected,
  layersOf,
  removeLayers,
  select,
  selectAll,
  setMode,
  setState,
  toggleSelected,
  useStudio,
} from "../state/store";
import { useMarks } from "../state/marks";
import type { NodeCommand } from "../../../../tooling/catalog";
import { toggleShown } from "../state/actions";
import { moveCommands } from "../state/arrange";
import { fits } from "../state/nesting";
import {
  childrenOf,
  outermost,
  parentOf,
  pathTo,
  subtreeEnd,
} from "../state/tree";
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

/** A place between or inside rows, for an element that changes its container. */
type Nest = {
  parent: string;
  index?: number;
  row: string;
  edge: "inside" | "before" | "after";
};

/** A drag of rows. The canvas shows its result while the tree keeps the order from the start. */
type RowDrag = {
  /** The row under the pointer. Other selected rows come along. */
  id: string;
  ids: readonly string[];
  layers: Layer[];
  revision: string;
  edit: ReturnType<typeof dragEdit>;
  shown: string;
};

export function Layers() {
  const live = useStudio(layersOf);
  const [drag, setDrag] = useState<RowDrag>();
  const layers = drag?.layers ?? live;
  const moving = drag?.id;
  const selection = useStudio((s) => s.selection);
  const selected = useStudio((s) => s.selected);
  const opened = useStudio((s) => s.opened.ids);
  const hovered = useStudio((s) => s.hovered);
  const design = useStudio((s) => s.mode === "design");
  const locked = useStudio(isLocked);
  const marks = useMarks();
  const staged = useStudio((s) => !!s.staged);
  const inserting = useStudio((s) =>
    s.drag?.kind === "insert" ? s.drag : undefined,
  );
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const [over, setOver] = useState<string>();
  const [nest, setNest] = useState<Nest>();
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
      ?.querySelector(`[data-layer="${selected}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selected, rows]);

  const toggle = (id: string, open?: boolean) =>
    setCollapsed((before) => {
      const next = new Set(before);
      if (open ?? before.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const pivot = useRef("");
  const choose = (id: string) => {
    setMode("design");
    select(id);
    reveal(id);
    pivot.current = id;
  };
  /** Shift selects the rows from the last chosen one to this. Ctrl/Cmd adds or removes one. */
  function click(e: React.MouseEvent, id: string) {
    if (e.ctrlKey || e.metaKey) {
      setMode("design");
      toggleSelected(id);
      pivot.current = id;
      return;
    }
    const from = rows.findIndex(
      (l) => l.id === (pivot.current || selected || id),
    );
    if (!e.shiftKey || from < 0) return choose(id);
    const to = rows.findIndex((l) => l.id === id);
    const range = rows.slice(Math.min(from, to), Math.max(from, to) + 1);
    // Rows deeper than the shallowest one belong to it or to one of its siblings.
    const depth = Math.min(...range.map((l) => l.depth));
    const ids = range.filter((l) => l.depth === depth).map((l) => l.id);
    setMode("design");
    selectAll(ids.includes(id) ? [...ids.filter((i) => i !== id), id] : ids);
  }

  const source = rows.findIndex((l) => l.id === moving);
  const group = rows[source]?.reorderGroup;
  const canDrop = (index: number) =>
    design &&
    drag?.ids.length === 1 &&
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
  const dropped = drag && (nest ?? destination) !== undefined;
  const commands: NodeCommand[] = !drag
    ? []
    : nest
      ? moveCommands(layers, drag.ids, nest)
      : destination !== undefined
        ? [{ type: "move", id: drag.id, to: rows[destination].id }]
        : [];
  const wanted = JSON.stringify(commands);
  const parentOfDrop = nest?.parent;
  // Show the place in the app as soon as the marker in the tree moves.
  useEffect(() => {
    if (!drag) return;
    if (wanted !== drag.shown) {
      drag.shown = wanted;
      const next = JSON.parse(wanted) as NodeCommand[];
      // The same gesture goes back to where it started, so it stays one step.
      if (next.length || drag.edit.started())
        drag.edit.update(
          next.length ? next : [{ type: "move", id: drag.id, to: drag.id }],
        );
    }
    setState({
      drag: {
        kind: "move",
        name: nameOfGroup(
          drag.ids.flatMap((id) => drag.layers.find((l) => l.id === id) ?? []),
        ),
        at: drag.revision,
        parent: parentOfDrop,
      },
    });
  }, [drag, wanted, parentOfDrop]);
  /** Let go of the rows. Without a place under the pointer everything goes back. */
  function endMove(drop: boolean) {
    if (!drag) return;
    if (drop && commands.length) {
      // The pointer can be faster than the effect above.
      if (wanted !== drag.shown) drag.edit.update(commands);
      void drag.edit.commit();
    } else drag.edit.cancel();
    setDrag(undefined);
    setOver(undefined);
    setNest(undefined);
    setState({ drag: undefined });
  }
  const point = (next: Nest | undefined) =>
    setNest((before) =>
      JSON.stringify(before) === JSON.stringify(next) ? before : next,
    );
  /** Where a component could go at the pointer, other than among its siblings. */
  function locateNest(e: React.DragEvent, name: string): Nest | undefined {
    const row = (e.target as Element).closest<HTMLElement>("[data-layer]");
    const index = rows.findIndex((l) => l.id === row?.dataset.layer);
    const layer = rows[index];
    if (!row || !layer) return;
    if (pathTo(layers, layer.id).some((l) => drag?.ids.includes(l.id))) return;
    const box = row.getBoundingClientRect();
    const place = (e.clientY - box.top) / box.height;
    const parent = parentOf(layers, layer.id);
    const holds = fits(layers, layer, name);
    const inside: Nest = { parent: layer.id, row: layer.id, edge: "inside" };
    if (holds && place > 0.25 && place < 0.75) return inside;
    if (canDrop(index)) return;
    // Below an open container is the start of its children.
    const open =
      childrenOf(layers, layer.id).length && !collapsed.has(layer.id);
    if (holds && place >= 0.75 && open)
      return { parent: layer.id, index: 0, row: layer.id, edge: "after" };
    if (parent && isLoose(layer) && fits(layers, parent, name)) {
      const after = place >= 0.5;
      return {
        parent: parent.id,
        index: layer.index! + (after ? 1 : 0),
        row: layer.id,
        edge: after ? "after" : "before",
      };
    }
    if (holds) return inside;
    // Rows that cannot hold the component stand for their container.
    const ancestor = pathTo(layers, layer.id)
      .reverse()
      .find((l) => fits(layers, l, name));
    return (
      ancestor && { parent: ancestor.id, row: ancestor.id, edge: "inside" }
    );
  }
  function locateInsert(e: React.DragEvent) {
    const place = locateNest(e, inserting!.name);
    if (place) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
    point(place);
    if (place?.parent !== inserting!.parent)
      setState({
        drag: { kind: "insert", name: inserting!.name, parent: place?.parent },
      });
    return place;
  }
  function locateDrop(e: React.DragEvent<HTMLDivElement>) {
    if (inserting) return void locateInsert(e);
    if (!moving) return;
    const movers = layers.filter((l) => drag!.ids.includes(l.id));
    const places = movers.every(isLoose)
      ? movers.map((l) => locateNest(e, l.name))
      : [];
    const same = new Set(places.map((p) => JSON.stringify(p))).size === 1;
    const place = same ? places[0] : undefined;
    point(place);
    if (place) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setOver(undefined);
      return;
    }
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
      if (e.shiftKey) toggleSelected(next.id);
      else choose(next.id);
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
      void removeLayers(isSelected(layer.id) ? selection : [layer.id]);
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
          aria-multiselectable="true"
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
            setNest(undefined);
            if (inserting)
              setState({ drag: { kind: "insert", name: inserting.name } });
          }}
          onDragOver={locateDrop}
          onDragEnter={locateDrop}
          onDrop={(e) => {
            if (inserting) {
              const place = locateInsert(e);
              setState({ drag: undefined });
              setNest(undefined);
              if (place) void insert(place.parent, inserting.name, place.index);
              return;
            }
            if (!dropped) return;
            e.preventDefault();
            endMove(true);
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
                  data-moving={drag?.ids.includes(l.id) ?? false}
                  data-hovered={hovered === l.id}
                  data-nest={nest?.row === l.id ? nest.edge : undefined}
                  aria-level={l.depth + 1}
                  aria-selected={
                    // The tree shows the order from before the drag.
                    drag ? drag.ids.includes(l.id) : selection.includes(l.id)
                  }
                  aria-expanded={parent ? open : undefined}
                  tabIndex={tabStop === l.id ? 0 : -1}
                  style={{ "--depth": l.depth } as React.CSSProperties}
                  title={`${l.name}${contentOf(l) ? ` “${contentOf(l)}”` : ""}, line ${l.line}`}
                  draggable={
                    design &&
                    !locked &&
                    !filter &&
                    (!!l.reorderGroup || isLoose(l))
                  }
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("application/x-nox-layer", l.id);
                    setRowHeight(
                      e.currentTarget.getBoundingClientRect().height,
                    );
                    motion.current = { y: e.clientY, direction: 0 };
                    const { layers, revision } = getState().model;
                    if (!isSelected(l.id)) select(l.id);
                    const ids = outermost(layers, getState().selection);
                    const edit = dragEdit(
                      ids.length > 1 ? `Move ${ids.length} layers` : undefined,
                    );
                    setDrag({
                      id: l.id,
                      ids,
                      layers,
                      revision,
                      edit,
                      shown: "[]",
                    });
                  }}
                  onDragEnd={() => endMove(false)}
                  onContextMenu={(e) => {
                    if (!design) return;
                    e.preventDefault();
                    if (!isSelected(l.id)) select(l.id);
                    setState({ menu: { x: e.clientX, y: e.clientY } });
                  }}
                  onPointerEnter={() => design && hover(l.id)}
                  onClick={(e) => click(e, l.id)}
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
                  {marks.has(l.id) && (
                    <span
                      className="layer-mark"
                      role="img"
                      aria-label={
                        marks.get(l.id) === "added"
                          ? "Added by the agent"
                          : "Changed by the agent"
                      }
                      title={
                        marks.get(l.id) === "added"
                          ? "Added by the agent"
                          : "Changed by the agent"
                      }
                    />
                  )}
                  <Badges layer={l} />
                  {design && openable.includes(l.name) && (
                    <button
                      type="button"
                      tabIndex={-1}
                      className="layer-open"
                      aria-pressed={opened.includes(l.id)}
                      aria-label={`Show ${l.name} while designing`}
                      title="Show while designing. This does not change the file."
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleShown(l.id);
                      }}
                    >
                      <Glyph
                        name={opened.includes(l.id) ? "eye" : "eyeOff"}
                        size={14}
                      />
                    </button>
                  )}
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
