/** Whether the letters occur in this order, with anything between them. */
function scattered(letters: string, text: string) {
  let at = -1;
  return [...letters].every((c) => (at = text.indexOf(c, at + 1)) >= 0);
}

/** How well one word fits a path. Lower is better, and undefined is not at all. */
function rank(word: string, path: string) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const tests = [
    name === word || name === word + ".tsx" || path === word,
    name.startsWith(word),
    name.includes(word),
    path.includes(word),
    scattered(word, name.replace(/\.tsx$/, "")),
  ];
  const first = tests.indexOf(true);
  return first < 0 ? undefined : first;
}

export type Openable = { path: string; screen?: boolean; problem?: string };
/**
 * What fits a query, in the order to offer it: what can be shown before what cannot, screens before
 * the parts of screens, and then the best match. Among equally good ones, the file that was open
 * last is first.
 */
export function inOrder<T extends Openable>(
  query: string,
  files: readonly T[],
  recent: readonly string[] = [],
): T[] {
  const kind = ({ problem, screen }: Openable) =>
    problem ? 2 : screen ? 0 : 1;
  const place = ({ path }: Openable) =>
    recent.includes(path) ? recent.indexOf(path) : recent.length;
  return ranked(query, files)
    .sort(
      (a, b) =>
        kind(a.file) - kind(b.file) ||
        a.rank - b.rank ||
        place(a.file) - place(b.file),
    )
    .map(({ file }) => file);
}

/** The paths that fit every word of a query, best first. */
export const matching = <T extends { path: string }>(
  query: string,
  files: readonly T[],
): T[] => ranked(query, files).map(({ file }) => file);
function ranked<T extends { path: string }>(
  query: string,
  files: readonly T[],
) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = files.flatMap((file) => {
    const ranks = words.map((word) => rank(word, file.path.toLowerCase()));
    if (ranks.includes(undefined)) return [];
    return [{ file, rank: ranks.reduce<number>((sum, r) => sum + r!, 0) }];
  });
  // Between equal ones, the shorter path has less that was not asked for.
  const length = words.length ? 1 : 0;
  return found.sort(
    (a, b) =>
      a.rank - b.rank ||
      length * (a.file.path.length - b.file.path.length) ||
      (a.file.path < b.file.path ? -1 : 1),
  );
}
