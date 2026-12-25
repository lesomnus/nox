import type { Command } from "../../../../tooling/catalog";

/**
 * Commands the edit engine does not accept yet. Turn a flag on once the server
 * supports the matching shape below. `batch`, `insertAt`, `remove` and
 * `duplicate` are already wired to drags, canvas drops and shortcuts. `wrap`,
 * `reparent` and `unset` only reserve their shape and still need UI.
 */
export const engine: Record<
  "batch" | "insertAt" | "remove" | "duplicate" | "wrap" | "reparent" | "unset",
  boolean
> = {
  batch: false,
  insertAt: false,
  remove: false,
  duplicate: false,
  wrap: false,
  reparent: false,
  unset: false,
};

type SetEdit = Extract<Command, { type: "set" }>;
type WithoutRevision<T> = T extends unknown ? Omit<T, "revision"> : never;
export type EngineRequest =
  /** Several property changes that undo as one step. */
  | { type: "batch"; commands: WithoutRevision<SetEdit>[] }
  /** `index` counts JSX child elements of the container. */
  | { type: "insert"; id: string; name: string; index: number }
  | { type: "remove"; id: string }
  | { type: "duplicate"; id: string }
  | { type: "wrap"; id: string; name: string }
  /** Move into another container. `index` counts JSX child elements. */
  | { type: "reparent"; id: string; parent: string; index: number }
  | { type: "unset"; id: string; name: string };
export type Edit = WithoutRevision<Command> | EngineRequest;
