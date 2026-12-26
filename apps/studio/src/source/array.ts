/** The index of the last item that passes, or -1. */
export function lastIndexOf<T>(
  items: readonly T[],
  test: (item: T) => boolean,
) {
  for (let i = items.length - 1; i >= 0; i--) if (test(items[i])) return i;
  return -1;
}
export const lastOf = <T>(items: readonly T[], test: (item: T) => boolean) =>
  items[lastIndexOf(items, test)] as T | undefined;
