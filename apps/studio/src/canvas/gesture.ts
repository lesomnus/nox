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
  const { threshold = 2 } = gesture;
  let moved = false;
  const begin = () => {
    moved = true;
    root.style.cursor = gesture.cursor ?? "";
    root.dataset.studioDragging = "";
  };
  const move = (event: PointerEvent) => {
    const dx = event.clientX - start.clientX;
    const dy = event.clientY - start.clientY;
    if (!moved && Math.hypot(dx, dy) < threshold) return;
    if (!moved) begin();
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
  const finish = () => {
    stop = undefined;
    root.style.cursor = "";
    delete root.dataset.studioDragging;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", key, true);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
  stop = cancel;
}
