type Point = { clientX: number; clientY: number };
export type Gesture = {
  cursor?: string;
  /** Pixels the pointer travels before the gesture starts moving. */
  threshold?: number;
  move: (event: PointerEvent, dx: number, dy: number) => void;
  /** `moved` is false for a press that stayed within the threshold. */
  end: (moved: boolean, event: PointerEvent) => void;
  cancel: () => void;
};

let stop: (() => void) | undefined;
export const gestureActive = () => !!stop;
/** Abort the current gesture as if Escape was pressed. */
export const cancelGesture = () => stop?.();

/**
 * Follow the pointer from a press to its release anywhere on the page. Every
 * drag in Studio uses this, so Escape cancels all of them the same way.
 */
export function startGesture(start: Point, gesture: Gesture) {
  stop?.();
  const root = document.documentElement;
  // A change at the root is one of every element, which holds up the first moves. Most drags stay
  // on the canvas.
  const { target } = start as Partial<PointerEvent>;
  const canvas =
    target instanceof Element && target.closest<HTMLElement>(".viewport");
  let marked: HTMLElement | undefined;
  const mark = (place?: HTMLElement) => {
    if (marked) {
      marked.style.cursor = "";
      delete marked.dataset.studioDragging;
    }
    marked = place;
    if (!place) return;
    place.style.cursor = gesture.cursor ?? "";
    place.dataset.studioDragging = "";
  };
  const { threshold = 2 } = gesture;
  let moved = false;
  const move = (event: PointerEvent) => {
    const dx = event.clientX - start.clientX;
    const dy = event.clientY - start.clientY;
    if (!moved && Math.hypot(dx, dy) < threshold) return;
    moved = true;
    const left =
      event.target instanceof Node && !marked?.contains(event.target);
    if (!marked) mark(canvas || root);
    else if (left && marked !== root) mark(root);
    gesture.move(event, dx, dy);
  };
  const end = (event: PointerEvent) => {
    finish();
    gesture.end(moved, event);
  };
  const cancel = () => {
    finish();
    gesture.cancel();
  };
  const key = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    cancel();
  };
  /** Text on the way is not selected. */
  const select = (event: Event) => {
    const isField =
      event.target instanceof Element &&
      event.target.closest("input, textarea");
    if (moved || !isField) event.preventDefault();
  };
  const finish = () => {
    stop = undefined;
    mark();
    window.removeEventListener("selectstart", select, true);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", key, true);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
  window.addEventListener("selectstart", select, true);
  stop = cancel;
}
