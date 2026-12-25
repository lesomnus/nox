import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  getState,
  hover,
  insert,
  isLocked,
  isSelected,
  layerById,
  select,
  setState,
  toggleSelected,
  useStudio,
} from "../state/store";
import { settleScreen, type EditSession } from "../client";
import { dom, inScreen } from "./dom";
import { locateInsert, startMarquee, startMove } from "./edits";
import { cancelGesture, gestureActive, startGesture } from "./gesture";
import { Overlay } from "./overlay";
import { drillInto, enterFrame, hoverAt, pickAt } from "./pick";
import { Artboard } from "./screen";
import {
  bringBack,
  frameCenter,
  frameFits,
  panBy,
  zoomBy,
  zoomToFit,
} from "./view";
import { isTextField } from "../toolbar/shortcuts";
import "./canvas.css";

/** Track Alt for distances and for using the app, and Space for the hand tool. */
function useModifiers() {
  const [held, setHeld] = useState({ alt: false, space: false });
  const over = useRef(false);
  const altDown = useRef(false);
  useEffect(() => {
    const change = (e: KeyboardEvent) => {
      const down = e.type === "keydown";
      if (e.key === "Alt") {
        altDown.current = down;
        if (over.current) e.preventDefault();
        setHeld((h) => ({ ...h, alt: down }));
        const { mode } = getState();
        if (!down) letGo();
        else if (over.current && mode === "design" && !gestureActive())
          setState({ passing: true });
      }
      if (e.code !== "Space") return;
      const target = e.target as HTMLElement;
      const free =
        over.current &&
        getState().mode === "design" &&
        !isTextField(target) &&
        !target.closest(
          "button,[role=menuitem],[role=option],[role=combobox],dialog",
        );
      if (down && free) e.preventDefault();
      if (!down || free) setHeld((h) => ({ ...h, space: down }));
    };
    const reset = () => {
      altDown.current = false;
      setHeld({ alt: false, space: false });
      letGo();
    };
    // Text that got the focus from an Alt+click keeps it, until something else does.
    const left = () => requestAnimationFrame(() => !altDown.current && letGo());
    window.addEventListener("focusout", left);
    window.addEventListener("keydown", change);
    window.addEventListener("keyup", change);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("focusout", left);
      window.removeEventListener("keydown", change);
      window.removeEventListener("keyup", change);
      window.removeEventListener("blur", reset);
    };
  }, []);
  return { ...held, over };
}

/** Stop passing clicks to the app, unless one of them led into a text field. */
function letGo() {
  const { activeElement: focused } = document;
  const typing = isTextField(focused) && inScreen(focused);
  if (getState().passing && !typing) setState({ passing: false });
}

/** Whether something under the pointer can scroll in the wheel direction. */
function scrolls(target: EventTarget | null, dx: number, dy: number) {
  for (
    let node = target instanceof Element ? target : null;
    node && !node.classList.contains("art");
    node = node.parentElement
  ) {
    const { overflowX, overflowY } = getComputedStyle(node);
    const free = (value: string) => value === "auto" || value === "scroll";
    if (dy && free(overflowY) && node.scrollHeight > node.clientHeight)
      return true;
    if (dx && free(overflowX) && node.scrollWidth > node.clientWidth)
      return true;
  }
  return false;
}

export function Canvas({ edit }: { edit: EditSession }) {
  const design = useStudio((s) => s.mode === "design");
  const view = useStudio((s) => s.view);
  const passing = useStudio((s) => s.passing);
  const viewport = useRef<HTMLDivElement>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const { alt, space, over } = useModifiers();

  useLayoutEffect(() => {
    if (!getState().viewReady) zoomToFit();
    // A window that changes its size keeps a centered frame in the center.
    const sizeNow = () => ({
      width: dom.viewport?.clientWidth ?? 0,
      height: dom.viewport?.clientHeight ?? 0,
    });
    let size = sizeNow();
    const observer = new ResizeObserver(() => (size = sizeNow()));
    if (dom.viewport) observer.observe(dom.viewport);
    const resize = () => {
      const next = sizeNow();
      const center = frameCenter();
      const move = (axis: "x" | "y", length: "width" | "height") =>
        Math.abs(center[axis] - size[length] / 2) < 2
          ? (next[length] - size[length]) / 2
          : 0;
      const [dx, dy] = [move("x", "width"), move("y", "height")];
      size = next;
      if (dx || dy) panBy(dx, dy);
    };
    window.addEventListener("resize", resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, []);
  useLayoutEffect(() => {
    // A panel that opens over the screen would hide what somebody works on.
    const pane = viewport.current!;
    let width = pane.clientWidth;
    const sizes = new ResizeObserver(() => {
      const before = width;
      width = pane.clientWidth;
      if (width < before && frameFits(before) && !frameFits(width))
        bringBack(width);
    });
    sizes.observe(pane);
    return () => sizes.disconnect();
  }, []);
  useEffect(() => {
    const node = viewport.current;
    const wheel = (e: WheelEvent) => {
      const zooming = e.ctrlKey || e.metaKey;
      if (!zooming && !design && scrolls(e.target, e.deltaX, e.deltaY)) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      if (zooming) {
        const step = Math.max(-25, Math.min(25, e.deltaY * unit));
        return zoomBy(Math.exp(-step * 0.01), e);
      }
      const sideways = e.shiftKey && !e.deltaX;
      panBy(
        -(sideways ? e.deltaY : e.deltaX) * unit,
        sideways ? 0 : -e.deltaY * unit,
      );
    };
    // React registers wheel listeners as passive, which cannot stop page zoom.
    node?.addEventListener("wheel", wheel, { passive: false });
    return () => node?.removeEventListener("wheel", wheel);
  }, [design]);

  const pan = (e: React.PointerEvent) => {
    let last = { x: 0, y: 0 };
    startGesture(e, {
      cursor: "grabbing",
      threshold: 0,
      move: (_, dx, dy) => {
        panBy(dx - last.x, dy - last.y);
        last = { x: dx, y: dy };
      },
      end: () => {},
      cancel: () => {},
    });
  };
  const pinch = (e: React.PointerEvent) => {
    const { current } = touches;
    const previous = current.get(e.pointerId);
    if (!previous || current.size !== 2) return;
    const other = [...current].find(([id]) => id !== e.pointerId)![1];
    const next = { x: e.clientX, y: e.clientY };
    current.set(e.pointerId, next);
    const spread = (p: typeof next) => Math.hypot(p.x - other.x, p.y - other.y);
    panBy((next.x - previous.x) / 2, (next.y - previous.y) / 2);
    zoomBy(spread(next) / Math.max(1, spread(previous)), {
      clientX: (next.x + other.x) / 2,
      clientY: (next.y + other.y) / 2,
    });
  };
  const release = (e: React.PointerEvent) =>
    touches.current.delete(e.pointerId);
  return (
    <div
      ref={(node) => {
        viewport.current = node;
        dom.viewport = node;
      }}
      role="region"
      aria-label="Canvas"
      className="viewport"
      data-mode={design ? "design" : "preview"}
      data-hand={space || undefined}
      data-passing={passing || undefined}
      tabIndex={0}
      onPointerEnter={() => {
        over.current = true;
      }}
      onPointerLeave={() => {
        over.current = false;
        hover("");
      }}
      onPointerDownCapture={(e) => {
        // A drag starts from what is measured now.
        flushSync(settleScreen);
        if (e.pointerType === "touch" && design) {
          touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (touches.current.size === 2) {
            cancelGesture();
            e.stopPropagation();
            return;
          }
        }
        // Text that got the focus from an Alt+click keeps it until a click without Alt.
        if (passing && !e.altKey) {
          (document.activeElement as HTMLElement | null)?.blur();
          setState({ passing: false });
        }
        if (e.button !== 1 && !space) return;
        // The hand works over handles and running controls too.
        e.preventDefault();
        e.stopPropagation();
        pan(e);
      }}
      onPointerMove={(e) => {
        if (touches.current.size === 2) return pinch(e);
        if (!design || gestureActive() || space) return;
        // Handles and gap regions explain themselves.
        if (
          (e.target as Element).closest(
            ".handle,.frame-edge,.frame-title,.insert-slot,.insert-empty",
          )
        )
          return hover("");
        hoverAt(e, e.ctrlKey || e.metaKey);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerDown={(e) => {
        if (!design || e.button !== 0) return;
        enterFrame(e);
        const hit = pickAt(e, e.ctrlKey || e.metaKey);
        const layer = hit && layerById(getState(), hit.id);
        // Alt goes to the app, except for dragging a copy of what is selected.
        if (e.altKey) {
          if (
            layer?.index !== undefined &&
            isSelected(layer.id) &&
            !isLocked(getState())
          )
            startMove(e, layer);
          return;
        }
        const point = { clientX: e.clientX, clientY: e.clientY };
        if (!hit || !layer) {
          startMarquee(point, e.shiftKey, () => e.shiftKey || select(""));
          return;
        }
        // The outermost layer cannot move, so a drag on its background selects instead.
        if (!layer.depth && layer.index === undefined) {
          if (!e.shiftKey) select(hit.id, hit.instance);
          startMarquee(point, e.shiftKey, () => {
            if (e.shiftKey) toggleSelected(hit.id, hit.instance);
            else select(hit.id, hit.instance);
          });
          return;
        }
        if (e.shiftKey) return toggleSelected(hit.id, hit.instance);
        if (!isSelected(hit.id)) select(hit.id, hit.instance);
        else if (getState().selection.length === 1)
          select(hit.id, hit.instance);
        if (!isLocked(getState())) startMove(e, layer);
      }}
      onContextMenu={(e) => {
        if (!design || passing) return;
        e.preventDefault();
        enterFrame(e);
        const hit = pickAt(e, e.ctrlKey || e.metaKey);
        if (!hit) select("");
        else if (!isSelected(hit.id)) select(hit.id, hit.instance);
        setState({ menu: { x: e.clientX, y: e.clientY } });
      }}
      onDragStart={(e) => {
        // Links and images of the app would start a drag of their own.
        if (design) e.preventDefault();
      }}
      onDoubleClick={(e) => {
        if (
          design &&
          !e.altKey &&
          !(e.target as Element).closest(".handle,.insert-slot,.insert-empty")
        )
          drillInto(e);
      }}
      onDragOver={(e) => {
        const { drag } = getState();
        if (drag?.kind !== "insert") return;
        const place = locateInsert(e, drag.name);
        if (place && !place.reason) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }
        const next: typeof drag = {
          kind: "insert",
          name: drag.name,
          ...(place?.reason === undefined
            ? { parent: place?.parent, line: place?.line }
            : { parent: place.refused, reason: place.reason }),
        };
        if (JSON.stringify(next) !== JSON.stringify(drag))
          setState({ drag: next });
      }}
      onDragLeave={(e) => {
        const { drag } = getState();
        if (
          drag?.kind === "insert" &&
          !(
            e.relatedTarget instanceof Node &&
            e.currentTarget.contains(e.relatedTarget)
          )
        )
          setState({ drag: { kind: "insert", name: drag.name } });
      }}
      onDrop={(e) => {
        const { drag } = getState();
        if (drag?.kind !== "insert") return;
        e.preventDefault();
        const place = locateInsert(e, drag.name);
        setState({ drag: undefined });
        if (place?.parent) void insert(place.parent, drag.name, place.index);
      }}
    >
      <div
        ref={(node) => {
          dom.world = node;
        }}
        className="world"
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
        }}
      >
        <Artboard edit={edit} />
      </div>
      <Overlay alt={alt} />
      <PointerBadge />
    </div>
  );
}

/** The value being dragged, next to the pointer. */
function PointerBadge() {
  const label = useStudio((s) =>
    s.drag?.kind === "value" ? s.drag.label : "",
  );
  const badge = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const follow = (e: PointerEvent) => {
      const box = dom.viewport?.getBoundingClientRect();
      if (box && badge.current)
        badge.current.style.transform = `translate(${e.clientX - box.x + 14}px, ${e.clientY - box.y + 14}px)`;
    };
    window.addEventListener("pointermove", follow, true);
    return () => window.removeEventListener("pointermove", follow, true);
  }, []);
  return (
    <div ref={badge} className="pointer-badge" hidden={!label} role="status">
      {label}
    </div>
  );
}
