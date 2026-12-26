import { load, save } from "./persist";

/*
 * The states that several controls of a screen have on purpose. The code cannot tell, so this
 * browser remembers it, like everything that belongs to the person and not to the product.
 */
type Intended = Readonly<Record<string, readonly string[]>>;
let all: Intended | undefined;
const none: readonly string[] = [];
export const intendedStates = (file: string) =>
  (all ??= load<Record<string, readonly string[]>>(
    "shared states",
  ) as Intended)[file] ?? none;
export function intendState(file: string, name: string) {
  const names = new Set([...intendedStates(file), name]);
  all = { ...all, [file]: [...names] };
  save("shared states", all);
}
