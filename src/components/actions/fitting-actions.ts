/**
 * Which buttons stay in a line of `room`. The last ones go first, and those that are
 * `kept` only stay. As soon as one goes, the button of the menu needs room as well.
 */
export function fittingActions(
  widths: readonly number[],
  kept: readonly boolean[],
  room: number,
  gap: number,
  menu: number,
  always = false,
) {
  const shown = widths.map(() => true);
  const needs = () => {
    const visible = widths.filter((_, index) => shown[index]);
    const more = always || visible.length < widths.length;
    return (
      visible.reduce((sum, width) => sum + width, more ? menu : 0) +
      gap * Math.max(0, visible.length - (more ? 0 : 1))
    );
  };
  for (let index = widths.length - 1; index >= 0; index--) {
    // Half a pixel is a rounding of the browser.
    if (needs() <= room + 0.5) break;
    if (!kept[index]) shown[index] = false;
  }
  return shown;
}
