export type DiffLine = {
  kind: "same" | "added" | "removed";
  text: string;
  /** Line numbers in the two versions, from 1. */
  before?: number;
  after?: number;
};
/** A run of lines, or the number of unchanged lines that are left out. */
export type Hunk = { lines: DiffLine[] } | { skipped: number };

const LIMIT = 4_000_000;

/** Compares two texts line by line. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const rows = a.length - head - tail;
  const columns = b.length - head - tail;
  const lines: DiffLine[] = [];
  const same = (i: number, j: number) =>
    lines.push({ kind: "same", text: a[i], before: i + 1, after: j + 1 });
  const removed = (i: number) =>
    lines.push({ kind: "removed", text: a[i], before: i + 1 });
  const added = (j: number) =>
    lines.push({ kind: "added", text: b[j], after: j + 1 });
  for (let i = 0; i < head; i++) same(i, i);
  if (rows * columns > LIMIT) {
    for (let i = 0; i < rows; i++) removed(head + i);
    for (let j = 0; j < columns; j++) added(head + j);
  } else {
    // The length of the longest common rest from each pair of lines.
    const width = columns + 1;
    const best = new Uint32Array((rows + 1) * width);
    for (let i = rows - 1; i >= 0; i--)
      for (let j = columns - 1; j >= 0; j--)
        best[i * width + j] =
          a[head + i] === b[head + j]
            ? best[(i + 1) * width + j + 1] + 1
            : Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);
    let i = 0;
    let j = 0;
    while (i < rows || j < columns)
      if (i < rows && j < columns && a[head + i] === b[head + j])
        same(head + i++, head + j++);
      else if (
        i < rows &&
        (j === columns || best[(i + 1) * width + j] >= best[i * width + j + 1])
      )
        removed(head + i++);
      else added(head + j++);
  }
  for (let k = tail; k > 0; k--) same(a.length - k, b.length - k);
  return lines;
}

/** Keeps a few lines around each change, and around a line of the new version. */
export function hunksOf(
  lines: DiffLine[],
  context = 2,
  around?: number,
): Hunk[] {
  const near = lines.map(() => false);
  lines.forEach((line, index) => {
    if (line.kind === "same" && (!around || line.after !== around)) return;
    const end = Math.min(lines.length - 1, index + context);
    for (let i = Math.max(0, index - context); i <= end; i++) near[i] = true;
  });
  const hunks: Hunk[] = [];
  for (let i = 0; i < lines.length; ) {
    let end = i;
    while (end < lines.length && near[end] === near[i]) end++;
    // Saying that one line is missing takes as much room as the line.
    if (near[i] || end - i === 1) {
      const last = hunks.at(-1);
      if (last && "lines" in last) last.lines.push(...lines.slice(i, end));
      else hunks.push({ lines: lines.slice(i, end) });
    } else hunks.push({ skipped: end - i });
    i = end;
  }
  return hunks;
}

/** Puts lines next to each other: what was removed on the left, what took its place on the right. */
export function pairLines(
  lines: DiffLine[],
): [DiffLine | undefined, DiffLine | undefined][] {
  const pairs: [DiffLine | undefined, DiffLine | undefined][] = [];
  let removed: DiffLine[] = [];
  let added: DiffLine[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i++)
      pairs.push([removed[i], added[i]]);
    removed = [];
    added = [];
  };
  for (const line of lines)
    if (line.kind === "removed") removed.push(line);
    else if (line.kind === "added") added.push(line);
    else {
      flush();
      pairs.push([line, line]);
    }
  flush();
  return pairs;
}
