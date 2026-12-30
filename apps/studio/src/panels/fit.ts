/** Room that the canvas keeps, so that a frame of a phone can be edited in it. */
export const CANVAS_MIN = 320;
/** The width of the line between two panels, as `--ui-resize-handle-size` has it. */
export const LINE = 5;
export const limits = {
  left: { min: 180, max: 420, size: 248 },
  right: { min: 240, max: 480, size: 300 },
  bottom: { min: 120, max: 560, size: 220 },
  aside: { min: 280, max: 640, size: 340 },
};
type Side = "left" | "right" | "aside";
export type Widths = Partial<Record<Side, number>>;

/**
 * The widths panels really get in a window. What the person chose is kept, and returns when the
 * window is wide enough again. `aside` is left out if there is no room for a column of its own.
 */
export function fitPanels(width: number, wanted: Widths): Widths {
  const order: Side[] = ["right", "aside", "left"];
  const fitted: Widths = {};
  let room = width - CANVAS_MIN;
  let least = 0;
  for (const side of order) {
    if (wanted[side] === undefined) continue;
    const { min, max } = limits[side];
    fitted[side] = Math.max(min, Math.min(max, wanted[side]));
    room -= LINE + fitted[side];
    least += LINE + min;
  }
  if (
    fitted.right !== undefined &&
    fitted.aside !== undefined &&
    width - CANVAS_MIN < least
  )
    return fitPanels(width, { ...wanted, aside: undefined });
  for (const side of order) {
    if (room >= 0) break;
    const size = fitted[side];
    if (size === undefined) continue;
    const less = Math.min(-room, size - limits[side].min);
    fitted[side] = size - less;
    room += less;
  }
  return fitted;
}
