/** What to change in a class list. The classes to add take the place of the first one that goes. */
export type ClassChange = {
  add?: readonly string[];
  remove?: readonly string[];
};

/** What separates classes in HTML. */
const blank = /[ \t\n\f\r]+/;
export const splitClassList = (text: string) =>
  text.split(blank).filter(Boolean);
export const isClassName = (name: string) => !!name && !blank.test(name);

/** The class list after a change. Every other class stays as it is and where it is. */
export function changeClasses(
  list: readonly string[],
  { add = [], remove = [] }: ClassChange,
): string[] {
  const kept = list.filter((name) => !remove.includes(name));
  const fresh = [...new Set(add)].filter((name) => !kept.includes(name));
  const first = list.findIndex((name) => remove.includes(name));
  // Everything in front of the first one that goes stays.
  const at = first < 0 ? kept.length : first;
  return [...kept.slice(0, at), ...fresh, ...kept.slice(at)];
}

/** The changes that lead from one class list to another, or undefined if they cannot say it. */
export function classChanges(
  before: readonly string[],
  after: readonly string[],
): ClassChange[] | undefined {
  // The longest list of classes that both have in the same order.
  const best = Array.from({ length: before.length + 1 }, () =>
    new Array<number>(after.length + 1).fill(0),
  );
  for (let i = before.length - 1; i >= 0; i--)
    for (let j = after.length - 1; j >= 0; j--)
      best[i][j] =
        before[i] === after[j]
          ? best[i + 1][j + 1] + 1
          : Math.max(best[i + 1][j], best[i][j + 1]);
  const changes: ClassChange[] = [];
  let [i, j] = [0, 0];
  while (i < before.length || j < after.length) {
    if (i < before.length && before[i] === after[j]) {
      i++;
      j++;
      continue;
    }
    const remove: string[] = [];
    const add: string[] = [];
    while (
      (i < before.length || j < after.length) &&
      !(i < before.length && before[i] === after[j])
    )
      if (
        j >= after.length ||
        (i < before.length && best[i + 1][j] >= best[i][j + 1])
      )
        remove.push(before[i++]);
      else add.push(after[j++]);
    // A new class goes in front of the next one by taking its place together with it.
    if (!remove.length && i < before.length) {
      remove.push(before[i]);
      add.push(before[i]);
    }
    changes.push({
      ...(add.length && { add }),
      ...(remove.length && { remove }),
    });
  }
  const now = changes.reduce(changeClasses, before);
  return now.join(" ") === after.join(" ") ? changes : undefined;
}
