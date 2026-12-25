export type EditErrorCode =
  | "syntax"
  | "unknown_node"
  | "stale_node"
  | "stale_revision"
  | "unknown_property"
  | "locked_property"
  | "invalid_value"
  | "not_container"
  | "unavailable_component"
  | "name_conflict"
  | "missing_import"
  | "not_siblings"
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
