export type EditErrorCode =
  | "syntax"
  | "unknown_node"
  | "stale_node"
  | "stale_revision"
  | "unknown_property"
  | "locked_property"
  | "required_property"
  | "invalid_value"
  | "invalid_css"
  | "out_of_range"
  | "invalid_path"
  | "invalid_index"
  | "invalid_snippet"
  | "not_container"
  | "no_root"
  | "not_child"
  | "shared_node"
  | "occupied_slot"
  | "own_descendant"
  | "different_scope"
  | "unavailable_component"
  | "name_conflict"
  | "not_siblings"
  | "invalid_name"
  | "name_taken"
  | "needs_scope"
  | "unsupported_command";

// The code is stable and shared with the Rust engine. The message may change.
export class EditError extends Error {
  constructor(
    readonly code: EditErrorCode,
    message: string,
  ) {
    super(message);
  }
}
