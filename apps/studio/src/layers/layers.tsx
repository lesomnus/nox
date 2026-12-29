import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  FindBar,
  FindBarControls,
  FindBarIcon,
  FindBarInput,
  ScrollArea,
} from "@lesomnus/nox";
import type { Layer } from "../../../../tooling/catalog";
import { nameOfGroup } from "../canvas/edits";
import { shift } from "../state/shift";
import { dom } from "../canvas/dom";
import { enterSelection } from "../canvas/pick";
import { reveal } from "../canvas/view";
import { isExpanded, openable } from "../frame/protocol";
import {
  dragEdit,
  getState,
  hover,
  isStill,
  isLoose,
  isMovable,
  openInsert,
  isSelected,
  keepOpened,
  layerById,
  layersOf,
  lendOpened,
  nameLayer,
  nameOfLayer,
  neighborOf,
  removeLayers,
  select,
  selectAll,
  setMode,
  setState,
  startRename,
  toggleSelected,
  useStudio,
  wholeModel,
} from "../state/store";
import {
  hiddenNow,
  isHiddenItself,
  isHiddenLayer,
  isLockedItself,
  isLockedLayer,
  toggleHidden,
  toggleLocked,
  withSelection,
} from "../state/aside";
import { insertShown } from "../state/overlays";
import { useOthers } from "../state/others";
import { useMarks } from "../state/marks";
import type { NodeCommand } from "../../../../tooling/catalog";
import { selectParent, toggleShown } from "../state/actions";
import { moveCommands, withSpaces } from "../state/arrange";
import { fits } from "../state/nesting";
import { emptySlots } from "../state/slots";
import { componentNamed } from "../state/component";
import { givenIn, rowsOfGiven } from "../state/given";
import {
  childrenOf,
  holdsLayers,
  indexOf,
  outermost,
  parentOf,
  pathTo,
  subtreeEnd,
} from "../state/tree";
import { AddIcon } from "@lesomnus/nox/icons/semantic";
import { forgetName, labelOf, looks, Row, type RowHandlers } from "./row";
import { ROW, Space, useVisibleRows } from "./window";
import "./layers.css";

/** A place between or inside rows, for an element that changes its container. */
/** The parts of a drawing are many and seldom wanted, so it is closed until somebody opens it. */
const isDrawing = (layer: Layer) =>
  !!layer.html && !layer.drawing && layer.name === "svg";
const stateOf = (
  id: string,
  own: (id: string) => boolean,
  any: (id: string) => boolean,
) => (own(id) ? "own" : any(id) ? "around" : "");
type Ids = ReadonlySet<string>;
/** The set has the layers that somebody closed, and the drawings that somebody opened. */
const isClosed = (ids: Ids, layer: Layer) =>
  ids.has(layer.id) !== isDrawing(layer);
const flipped = (ids: Ids, { id }: Layer): Ids =>
  ids.has(id)
    ? new Set([...ids].filter((i) => i !== id))
    : new Set(ids).add(id);
const withOpen = (ids: Ids, layer: Layer) =>
  isClosed(ids, layer) ? flipped(ids, layer) : ids;
const withClosed = (ids: Ids, layer: Layer) =>
  isClosed(ids, layer) ? ids : flipped(ids, layer);
type Nest = {
  parent: string;
  index?: number;
  row: string;
  edge: "inside" | "before" | "after";
  slot?: string;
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
  /** The layer whose empty slots were in the tree when it began. */
  holder: string;
};

export function Layers() {
  const live = useStudio(layersOf);
  const [drag, setDrag] = useState<RowDrag>();
  const layers = drag?.layers ?? live;
  const moving = drag?.id;
  const selection = useStudio((s) => s.selection);
  const selected = useStudio((s) => s.selected);
  const opened = useStudio((s) => s.opened.ids);
  // A new one for every change of what is locked or hidden.
  useStudio(hiddenNow);
  const hovered = useStudio((s) => s.hovered);
  const design = useStudio((s) => s.mode === "design");
  const locked = useStudio(isStill);
  // Taking hold of a row selects it, and the places it could go to have to stay.
  const holder = drag ? drag.holder : selection.length === 1 ? selected : "";
  const marks = useMarks();
  const staged = useStudio((s) => !!s.staged);
  const inserting = useStudio((s) =>
    s.drag?.kind === "insert" ? s.drag : undefined,
  );
  const others = useOthers();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const [over, setOver] = useState<string>();
  const [nest, setNest] = useState<Nest>();
  const [rowHeight, setRowHeight] = useState(0);
  const motion = useRef({ y: 0, direction: 0 });
  const list = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const renaming = useStudio((s) => s.renaming?.id);

  // A row that the search hides could not be renamed.
  useLayoutEffect(() => {
    if (renaming) setQuery("");
    else forgetName();
  }, [renaming]);
  const filter = query.trim().toLowerCase();
  const rows = useMemo(() => {
    if (filter) {
      const shown = new Set<string>();
      for (const layer of layers)
        if (
          `${nameOfLayer(layer)} ${layer.name} ${labelOf(layer)}`
            .toLowerCase()
            .includes(filter)
        )
          for (const part of pathTo(layers, layer.id)) shown.add(part.id);
      return layers.filter((l) => shown.has(l.id));
    }
    const visible: Layer[] = [];
    for (let i = 0; i < layers.length; ) {
      visible.push(layers[i]);
      i = isClosed(collapsed, layers[i]) ? subtreeEnd(layers, i) : i + 1;
    }
    return visible;
  }, [layers, collapsed, filter]);

  const code = useStudio((s) => (s.component ? s.source : ""));
  const given = useMemo(() => {
    const open =
      code && !filter && componentNamed(wholeModel(), getState().component);
    return open ? rowsOfGiven(layers, rows, givenIn(code, open)) : undefined;
  }, [code, layers, rows, filter]);

  // A layer picked on the canvas opens its ancestors and scrolls into view.
  useLayoutEffect(() => {
    const ancestors = pathTo(layersOf(getState()), selected).slice(0, -1);
    setCollapsed((before) => ancestors.reduce(withOpen, before));
  }, [selected]);
  /** Scrolls as far as needed to show a row, which may not exist yet. */
  const bringIntoView = (index: number) => {
    const { current: pane } = viewport;
    if (!pane || !list.current || index < 0) return;
    const start =
      list.current.getBoundingClientRect().top -
      pane.getBoundingClientRect().top +
      pane.scrollTop;
    const top = start + index * ROW;
    if (top < pane.scrollTop) pane.scrollTop = top;
    else if (top + ROW > pane.scrollTop + pane.clientHeight)
      pane.scrollTop = top + ROW - pane.clientHeight;
  };
  useLayoutEffect(() => {
    if (selected) bringIntoView(rows.findIndex((l) => l.id === selected));
  }, [selected, rows]);

  const toggle = (id: string, open?: boolean) =>
    setCollapsed((before) => {
      const layer = layerById(getState(), id);
      if (!layer) return before;
      return (open ?? isClosed(before, layer))
        ? withOpen(before, layer)
        : withClosed(before, layer);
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
      ? withSpaces(layers, moveCommands(layers, drag.ids, nest))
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
    lendOpened(parentOfDrop, drag.revision);
  }, [drag, wanted, parentOfDrop]);
  /** Let go of the rows. Without a place under the pointer everything goes back. */
  function endMove(drop: boolean) {
    if (!drag) return;
    if (drop && commands.length) {
      // The pointer can be faster than the effect above.
      if (wanted !== drag.shown) drag.edit.update(commands);
      lendOpened(parentOfDrop, drag.revision);
      keepOpened();
      void drag.edit.commit();
    } else {
      lendOpened();
      drag.edit.cancel();
    }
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
  function locateNest(
    e: React.DragEvent,
    item: string | Layer,
  ): Nest | undefined {
    const target = e.target as Element;
    const slot = target.closest<HTMLElement>("[data-into]")?.dataset.into;
    if (slot !== undefined) {
      const into = rows.find((l) => l.id === holder);
      if (!into || !fits(layers, into, item, slot)) return;
      const around = pathTo(layers, into.id);
      if (around.some((l) => drag?.ids.includes(l.id))) return;
      return { parent: into.id, slot, row: "", edge: "inside" };
    }
    const row = target.closest<HTMLElement>("[data-layer]");
    const index = rows.findIndex((l) => l.id === row?.dataset.layer);
    const layer = rows[index];
    if (!row || !layer) return;
    if (pathTo(layers, layer.id).some((l) => drag?.ids.includes(l.id))) return;
    const box = row.getBoundingClientRect();
    const place = (e.clientY - box.top) / box.height;
    const parent = parentOf(layers, layer.id);
    const holds = fits(layers, layer, item);
    const inside: Nest = { parent: layer.id, row: layer.id, edge: "inside" };
    if (holds && place > 0.25 && place < 0.75) return inside;
    if (canDrop(index)) return;
    // Below an open container is the start of its children.
    const open =
      childrenOf(layers, layer.id).length && !isClosed(collapsed, layer);
    if (holds && place >= 0.75 && open)
      return { parent: layer.id, index: 0, row: layer.id, edge: "after" };
    if (parent && isLoose(layer) && fits(layers, parent, item)) {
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
      .find((l) => fits(layers, l, item));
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
    lendOpened(place?.parent);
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
    const places = movers.every(isMovable)
      ? movers.map((l) => locateNest(e, l))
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
  function grab(e: React.DragEvent, id: string) {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/x-nox-layer", id);
    setRowHeight(e.currentTarget.getBoundingClientRect().height);
    motion.current = { y: e.clientY, direction: 0 };
    const { layers, revision } = getState().model;
    const { selection: before } = getState();
    if (!isSelected(id)) select(id);
    const ids = outermost(layers, getState().selection);
    const edit = dragEdit(
      `Move ${nameOfGroup(layers.filter((l) => ids.includes(l.id)))}`,
    );
    setDrag({
      id,
      ids,
      layers,
      revision,
      edit,
      shown: "[]",
      holder: before.length === 1 ? before[0] : "",
    });
  }
  const rowOf = (id: string) =>
    list.current?.querySelector<HTMLElement>(`[data-layer="${id}"]`);
  // Rows are called like their layers, whose IDs change with the file. After an edit with the
  // keyboard the focus goes with the layer.
  const following = useRef(false);
  useEffect(() => {
    const stop = () => void (following.current = false);
    window.addEventListener("pointerdown", stop, true);
    return () => window.removeEventListener("pointerdown", stop, true);
  }, []);
  useLayoutEffect(() => {
    if (!following.current || !selected) return;
    const { activeElement: at } = document;
    if (at === document.body || (at?.closest(".layer") && !renaming))
      rowOf(selected)?.focus({ preventScroll: true });
    else following.current = false;
  }, [selected, layers]);
  function keys(e: React.KeyboardEvent, layer: Layer, index: number) {
    // Shortcuts such as Duplicate select something else as well.
    following.current = isSelected(layer.id);
    if (e.ctrlKey || e.metaKey) return;
    const focus = (next?: Layer) => {
      if (!next) return;
      if (e.shiftKey) toggleSelected(next.id);
      else choose(next.id);
      // The row may be too far away to exist yet.
      flushSync(() => bringIntoView(rows.indexOf(next)));
      rowOf(next.id)?.focus({ preventScroll: true });
    };
    const children = childrenOf(layers, layer.id);
    const open = !isClosed(collapsed, layer);
    if (e.altKey) {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      const { revision } = getState().model;
      const by = e.key === "ArrowUp" ? -1 : 1;
      shift(isSelected(layer.id) ? selection : [layer.id], revision, by);
      following.current = true;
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
    } else if (e.key === " ") choose(layer.id);
    else if (e.key === "Enter") {
      if (!isSelected(layer.id)) choose(layer.id);
      setMode("design");
      if (e.shiftKey) selectParent();
      else enterSelection();
      following.current = true;
    } else if (e.key === "F2") startRename(layer.id);
    else if (e.key === "Delete" || e.key === "Backspace") {
      const ids = isSelected(layer.id) ? selection : [layer.id];
      const next = neighborOf(ids);
      void removeLayers(ids, next ? [next.id] : []);
      following.current = true;
      if (isSelected(next?.id ?? "")) {
        flushSync(() => bringIntoView(rows.indexOf(next!)));
        rowOf(next!.id)?.focus({ preventScroll: true });
      }
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
  const place = new Map(rows.map((l, index) => [l.id, index]));
  const tabStop = place.has(selected) ? selected : rows[0]?.id;
  // The focus and a drag end when their row goes away, so those rows stay.
  const shown = useVisibleRows(
    viewport,
    rows.length,
    [tabStop, moving, renaming].map((id) => place.get(id ?? "") ?? -1),
  );
  const now: RowHandlers = {
    click,
    hover: (id) => design && hover(id),
    keys(e, id) {
      const index = place.get(id);
      if (index !== undefined) keys(e, rows[index], index);
    },
    toggle: (id) => toggle(id),
    menu(e, id) {
      if (!design) return;
      e.preventDefault();
      if (!isSelected(id)) select(id);
      setState({ menu: { x: e.clientX, y: e.clientY } });
    },
    grab,
    release: () => endMove(false),
    expose: toggleShown,
    lock: (id) => toggleLocked(withSelection(id)),
    hide: (id) => toggleHidden(withSelection(id)),
    rename: (id) => startRename(id),
    renamed(id, name) {
      const { canvas } = getState().renaming ?? {};
      forgetName();
      setState({ renaming: undefined });
      if (name !== undefined) nameLayer(id, name);
      requestAnimationFrame(() => {
        // Whoever clicked somewhere else is there now.
        if (document.activeElement !== document.body) return;
        if (canvas) dom.viewport?.focus({ preventScroll: true });
        else rowOf(id)?.focus();
      });
    },
  };
  const latest = useRef(now);
  latest.current = now;
  // The same object for every row and every render, so that rows can stay as they are.
  const [handlers] = useState<RowHandlers>(() => ({
    click: (...args) => latest.current.click(...args),
    hover: (...args) => latest.current.hover(...args),
    keys: (...args) => latest.current.keys(...args),
    toggle: (...args) => latest.current.toggle(...args),
    menu: (...args) => latest.current.menu(...args),
    grab: (...args) => latest.current.grab(...args),
    release: (...args) => latest.current.release(...args),
    expose: (...args) => latest.current.expose(...args),
    lock: (...args) => latest.current.lock(...args),
    hide: (...args) => latest.current.hide(...args),
    rename: (...args) => latest.current.rename(...args),
    renamed: (...args) => latest.current.renamed(...args),
  }));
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
      <ScrollArea scrollbarLabel="Scroll layers" viewportRef={viewport}>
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
            if (inserting) {
              setState({ drag: { kind: "insert", name: inserting.name } });
              lendOpened();
            }
          }}
          onDragOver={locateDrop}
          onDragEnter={locateDrop}
          onDrop={(e) => {
            if (inserting) {
              const place = locateInsert(e);
              setState({ drag: undefined });
              setNest(undefined);
              if (place)
                void insertShown(
                  place.parent,
                  inserting.name,
                  place.index,
                  place.slot,
                );
              return;
            }
            if (!dropped) return;
            e.preventDefault();
            endMove(true);
          }}
        >
          {shown.map((index, i) => {
            const l = rows[index];
            const gap = index - (shown[i - 1] ?? -1) - 1;
            const place = nest?.row === l.id ? nest.edge : undefined;
            const parent = holdsLayers(layers, indexOf(layers, l.id));
            const dropping = slot === index;
            return (
              <Fragment key={l.id}>
                {gap > 0 && <Space rows={gap} />}
                <Row
                  {...looks(l)}
                  parent={parent}
                  open={!!filter || !isClosed(collapsed, l)}
                  moving={drag?.ids.includes(l.id) ?? false}
                  hovered={hovered === l.id}
                  // The tree shows the order from before the drag.
                  selected={
                    drag ? drag.ids.includes(l.id) : selection.includes(l.id)
                  }
                  nest={place}
                  tabStop={tabStop === l.id}
                  draggable={
                    design &&
                    !locked &&
                    !filter &&
                    (!!l.reorderGroup || isMovable(l))
                  }
                  renaming={renaming === l.id}
                  exposed={
                    design && openable.includes(l.name) && !isExpanded(l)
                      ? opened.includes(l.id)
                      : undefined
                  }
                  design={design}
                  held={stateOf(l.id, isLockedItself, isLockedLayer)}
                  hidden={stateOf(l.id, isHiddenItself, isHiddenLayer)}
                  mark={marks.get(l.id)}
                  others={others.filter((o) => o.layer === l.id)}
                  drop={dropping ? (after ? "after" : "before") : undefined}
                  dropHeight={dropping ? rowHeight : 0}
                  handlers={handlers}
                />
                {holder === l.id &&
                  design &&
                  !locked &&
                  !filter &&
                  emptySlots(l).map(({ name }) => (
                    <div
                      key={name}
                      role="presentation"
                      className="layer-empty"
                      data-into={name}
                      data-nest={nest?.slot === name ? "inside" : undefined}
                      style={{ "--depth": l.depth + 1 } as React.CSSProperties}
                    >
                      <button
                        type="button"
                        aria-label={`Insert into ${name} of ${nameOfLayer(l)}`}
                        title={`${name} is empty. Drop something here, or click to choose.`}
                        onClick={() => openInsert({ parent: l.id, slot: name })}
                      >
                        <span className="layer-prop">{name}</span>
                        <span className="layer-text">Empty</span>
                        <AddIcon size={12} />
                      </button>
                    </div>
                  ))}
                {given?.get(l.id)?.map(({ name, start, depth }) => (
                  <div
                    key={start}
                    role="note"
                    className="layer-given"
                    title={`Each use of ${getState().component} decides what is here.`}
                    style={{ "--depth": depth } as React.CSSProperties}
                  >
                    <span className="layer-prop">{name}</span>
                    <span className="layer-text">What a use puts here</span>
                  </div>
                ))}
              </Fragment>
            );
          })}
          {rows.length > 0 && (
            <Space rows={rows.length - 1 - (shown.at(-1) ?? -1)} />
          )}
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
