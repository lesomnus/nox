import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  getState,
  hover,
  isStill,
  isSelected,
  layerById,
  select,
  setState,
  toggleSelected,
  useStudio,
  placeNow,
} from "../state/store";
import { insertShown } from "../state/overlays";
import { load, save } from "../state/persist";
import { isTextField, typesText } from "../frame/keys";
import { awaitsText } from "../state/guard";
import { artAt, dom } from "./dom";
import { catchLateKeys } from "../toolbar/shortcuts";
import { locateInsert, startDraw, startMarquee, startMove } from "./edits";
import { focusCanvas } from "./focus";
import { hintNow, say, useFollow } from "./follow";
import { cancelGesture, gestureActive, startGesture } from "./gesture";
import { keepKeyboard, leaveScreen, typingInScreen } from "./frames";
import { EmptyScreen } from "./empty-screen";
import { Overlay } from "./overlay";
import { drillInto, enterFrame, hoverAt, pickAt } from "./pick";
import { Artboard } from "./screen";
import {
  bringBack,
  fitWhenLoaded,
  keepView,
  frameCenter,
  frameFits,
  keepFrame,
  panBy,
  zoomBy,
} from "./view";
import "./canvas.css";

/**
 * Track Alt for distances, Ctrl/Cmd+Alt for using the app, and Space for the hand tool. Alt alone
 * never reaches the app, as in Figma.
 */
function useModifiers() {
  const [held, setHeld] = useState({ alt: false, space: false });
  const over = useRef(false);
  const using = useRef(false);
  /** The pointer moved over the canvas since the last key that moves the focus or types. */
  const pointing = useRef(false);
  useEffect(() => {
    /** The space bar was taken for the hand, so that no button hears of it. */
    let hand = false;
    const down = new Set<string>();
    const change = (e: KeyboardEvent) => {
      const pressed = e.type === "keydown";
      if (["Alt", "Control", "Meta"].includes(e.key)) {
        if (pressed) down.add(e.key);
        else down.delete(e.key);
        const alt = down.has("Alt");
        const before = using.current;
        using.current = alt && (down.has("Control") || down.has("Meta"));
        // Without this, Alt opens the menu of some browsers.
        if (e.key === "Alt" && over.current) e.preventDefault();
        setHeld((h) => ({ ...h, alt: alt && !using.current }));
        const { mode } = getState();
        // A click just before the release may still be on its way to the frame.
        if (before && !using.current)
          void dom.link?.measure().then(() => using.current || letGo());
        else if (
          using.current &&
          over.current &&
          mode === "design" &&
          !gestureActive()
        )
          setState({ passing: true });
      }
    };
    const grab = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const pressed = e.type === "keydown";
      const target = e.target as HTMLElement;
      // After a click in a panel the focus is still there, but the pointer tells what is meant.
      // Somebody who goes through the page with Tab presses the button instead.
      const field = typesText(e) ? document.activeElement : null;
      const free =
        over.current &&
        getState().mode === "design" &&
        (!field || (pointing.current && yieldsSpace(field))) &&
        !awaitsText() &&
        (pointing.current || !target.closest("button,[role=treeitem]")) &&
        !target.closest(
          "[role=menu],[role=listbox],[role=combobox][aria-expanded=true],dialog",
        );
      if (!hand && !(pressed && free)) return;
      // Saves what was typed there.
      if (field && !hand) focusCanvas();
      hand = pressed;
      e.preventDefault();
      e.stopImmediatePropagation();
      setHeld((h) => ({ ...h, space: pressed }));
    };
    const moves = new Set(["Tab", "ArrowUp", "ArrowDown", "Home", "End"]);
    const walked = (e: KeyboardEvent) => {
      const types = isTextField(e.target) && e.code !== "Space";
      if (moves.has(e.key) || types) pointing.current = false;
    };
    const reset = () => {
      // The focus went into a frame, which is a window of its own.
      if (document.hasFocus()) return;
      down.clear();
      hand = false;
      using.current = false;
      setHeld({ alt: false, space: false });
      letGo();
    };
    // The browser tells where the focus is after the event.
    const later = () => setTimeout(reset);
    // Text that got the focus from such a click keeps it, until something else does.
    const left = () => requestAnimationFrame(() => using.current || letGo());
    window.addEventListener("focusout", left);
    window.addEventListener("keydown", change);
    window.addEventListener("keyup", change);
    // Before a row or a button that has the focus takes the space bar for itself.
    window.addEventListener("keydown", grab, true);
    window.addEventListener("keyup", grab, true);
    window.addEventListener("keydown", walked, true);
    window.addEventListener("blur", later);
    return () => {
      window.removeEventListener("focusout", left);
      window.removeEventListener("keydown", change);
      window.removeEventListener("keyup", change);
      window.removeEventListener("keydown", grab, true);
      window.removeEventListener("keyup", grab, true);
      window.removeEventListener("keydown", walked, true);
      window.removeEventListener("blur", later);
    };
  }, []);
  return { ...held, over, pointing };
}

/**
 * Whether a field of the inspector gives the space bar to the hand: one that nobody types in, whose
 * whole text a space would replace, and a number, which needs none.
 */
const yieldsSpace = (field: Element | null) =>
  field instanceof HTMLElement &&
  !!field.closest(".inspector") &&
  (field.dataset.idle === "true" || field.role === "spinbutton");

/** Stop passing clicks to the app, unless one of them led into a text field. */
function letGo() {
  if (getState().passing && !typingInScreen()) setState({ passing: false });
}

/**
 * On Linux the release of the middle button pastes the text that was selected last, in whatever
 * window. No other paste comes before the next key or press.
 */
function withoutPaste() {
  const over = new AbortController();
  const options = { capture: true, signal: over.signal };
  const drop = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  window.addEventListener("paste", drop, options);
  // The press that this belongs to is on its way down already.
  for (const name of ["keydown", "pointerdown"])
    window.addEventListener(name, () => over.abort(), options);
}

/** Scroll a page that does not fit into its frame, until it is at its end. */
function scrollFrame(at: WheelEvent, by: number) {
  const link = dom.links[dom.arts.indexOf(artAt(at, null))];
  const { y, max } = link?.mirror?.snapshot.scroll ?? { y: 0, max: 0 };
  if (!link || (by < 0 ? y <= 0 : y >= max - 1)) return false;
  link.post({ type: "scroll", by: by / getState().view.zoom });
  return true;
}

export function Canvas() {
  const design = useStudio((s) => s.mode === "design");
  const view = useStudio((s) => s.view);
  const passing = useStudio((s) => s.passing);
  const viewport = useRef<HTMLDivElement>(null);
  const tool = useStudio((s) => s.tool);
  useLayoutEffect(catchLateKeys, []);
  useLayoutEffect(keepKeyboard, []);
  /** The focus came with Tab. After a click or any other key everybody knows where it is. */
  const [tabbed, setTabbed] = useState(false);
  const lastKey = useRef("");
  useEffect(() => {
    const key = (e: Event) => {
      keepView();
      lastKey.current = e instanceof KeyboardEvent ? e.key : "";
      if (lastKey.current !== "Tab") setTabbed(false);
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", key, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", key, true);
    };
  }, []);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const { alt, space, over, pointing } = useModifiers();

  const place = useStudio(placeNow);
  useLayoutEffect(() => {
    // The view of last time can be from a larger window. What was cut off then stays so.
    const now = dom.viewport?.clientWidth ?? 0;
    const { width: last = Infinity } = load<{ width: number }>("pane");
    const cut = now < last && frameFits(last) && !frameFits(now);
    if (!getState().viewReady || cut) fitWhenLoaded();
  }, [place]);
  useLayoutEffect(() => {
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
      const fitted = frameFits(size.width);
      size = next;
      if (dx || dy) panBy(dx, dy);
      if (fitted && !frameFits(next.width)) bringBack(next.width);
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
    save("pane", { width });
    const sizes = new ResizeObserver(() => {
      const before = width;
      width = pane.clientWidth;
      save("pane", { width });
      if (width < before && frameFits(before) && !frameFits(width))
        bringBack(width);
    });
    sizes.observe(pane);
    return () => sizes.disconnect();
  }, []);
  const frames = useStudio((s) => s.frames);
  const frame = useStudio((s) => s.frame);
  const last = useRef({ place, frames, frame });
  useLayoutEffect(() => {
    const before = last.current;
    last.current = { place, frames, frame };
    if (before.place !== place) return;
    // Another frame, or a drag of the edge, which would run away from the pointer.
    if (before.frame !== frame || before.frames.length !== frames.length)
      return;
    if (before.frames[frame] !== frames[frame] && !gestureActive()) keepFrame();
  }, [place, frames, frame]);
  useEffect(() => {
    const node = viewport.current;
    const wheel = (e: WheelEvent) => {
      const zooming = e.ctrlKey || e.metaKey;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      if (zooming) {
        const step = Math.max(-25, Math.min(25, e.deltaY * unit));
        return zoomBy(Math.exp(-step * 0.01), e);
      }
      const sideways = e.shiftKey && !e.deltaX;
      const by = sideways ? 0 : e.deltaY * unit;
      if (design && by && scrollFrame(e, by)) return;
      panBy(-(sideways ? e.deltaY : e.deltaX) * unit, -by);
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
      data-tool={tool}
      data-tabbed={tabbed || undefined}
      onFocus={(e) =>
        setTabbed(e.target === e.currentTarget && lastKey.current === "Tab")
      }
      onBlur={() => setTabbed(false)}
      tabIndex={0}
      onPointerEnter={() => {
        over.current = true;
      }}
      onPointerLeave={() => {
        over.current = false;
        hover("");
      }}
      onPointerDownCapture={(e) => {
        if (e.pointerType === "touch" && design) {
          touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (touches.current.size === 2) {
            cancelGesture();
            e.stopPropagation();
            return;
          }
        }
        // Text that got the focus from a click into the app keeps it until a click without Alt.
        if (passing && !e.altKey) {
          leaveScreen();
          setState({ passing: false });
        }
        if (e.button !== 1 && !space) return;
        // The hand works over handles and running controls too.
        e.preventDefault();
        e.stopPropagation();
        if (e.button === 1) withoutPaste();
        pan(e);
      }}
      onPointerMove={(e) => {
        pointing.current = true;
        if (touches.current.size === 2) return pinch(e);
        if (!design || gestureActive() || space || tool) return;
        // Handles and gap regions explain themselves.
        if (
          (e.target as Element).closest(
            ".handle,.frame-edge,.frame-title,.insert-slot,.insert-empty,.text-lost",
          )
        )
          return hover("");
        hoverAt(e, e.ctrlKey || e.metaKey);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerDown={(e) => {
        if (!design || passing || e.button !== 0) return;
        enterFrame(e);
        if (tool)
          return startDraw({ clientX: e.clientX, clientY: e.clientY }, tool);
        const hit = pickAt(e, e.ctrlKey || e.metaKey);
        const layer = hit && layerById(getState(), hit.id);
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
        if (!isStill(getState())) startMove(e, layer);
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
          !passing &&
          !tool &&
          !(e.target as Element).closest(
            ".handle,.insert-slot,.insert-empty,.text-lost",
          )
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
        if (place?.parent)
          void insertShown(place.parent, drag.name, place.index);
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
        <Artboard />
      </div>
      <Overlay key={place} alt={alt} />
      <EmptyScreen key={`empty ${place}`} />
      <PointerBadge />
    </div>
  );
}

/** The value being dragged, next to the pointer. */
function PointerBadge() {
  // The position of an element is written next to it.
  const shown = useStudio(
    (s) => s.drag?.kind === "value" && s.drag.part !== "offset",
  );
  const badge = useRef<HTMLDivElement>(null);
  const last = useRef({ x: 0, y: 0 });
  const place = () => {
    const node = badge.current;
    if (!node) return;
    const label = shown ? hintNow().label : "";
    say(node, label);
    if (node.hidden === !!label) node.hidden = !label;
    const { x, y } = last.current;
    if (label) node.style.transform = `translate(${x + 14}px, ${y + 14}px)`;
  };
  useFollow(place);
  useEffect(() => {
    // Before the drag hears of it. The badge moves when the frame has drawn the position.
    const follow = (e: PointerEvent) => {
      const box = gestureActive() && dom.viewport?.getBoundingClientRect();
      if (box) last.current = { x: e.clientX - box.x, y: e.clientY - box.y };
    };
    window.addEventListener("pointermove", follow, true);
    return () => window.removeEventListener("pointermove", follow, true);
  }, []);
  return <div ref={badge} className="pointer-badge" hidden role="status" />;
}
