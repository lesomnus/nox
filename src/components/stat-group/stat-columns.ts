/**
 * How many of `count` figures go into a line with room for `room`. Lines that are all
 * full win, as long as they use half of the room: 8 are 4 + 4 and not 5 + 3. Otherwise
 * the last line is short, and never has a single one if another number avoids that.
 */
export function statColumns(count: number, room: number) {
  if (count <= room) return Math.max(1, count);
  for (let columns = room; columns >= Math.max(2, room / 2); columns--)
    if (count % columns === 0) return columns;
  for (let columns = room; columns >= Math.max(2, room / 2); columns--)
    if (count % columns !== 1) return columns;
  return room;
}
