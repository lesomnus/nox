import type { PropField } from "./fields";

export type Scalar = string | number | boolean;
type Tracks = readonly (string | number)[];
/** One `below` rule with its `width`. */
type Rule = { readonly [name: string]: Scalar | Tracks };
/** A static array or object literal. */
export type ListValue = Tracks | Rule | readonly Rule[];
export type Value = Scalar | ListValue;

/**
 * One element of an array literal or one member of an object literal. It has a
 * `value`, or `parts` of its own, or a `locked` with its source when code
 * computes it. Members have a `name`.
 */
export type Part = {
  name?: string;
  value?: Scalar;
  parts?: Part[];
  locked?: string;
  /** Where a locked part is. */
  line?: number;
};
/** From the outside in: an index into an array or the name of a member. */
export type Path = readonly (string | number)[];

/**
 * Edits that change every copy of an element. `template` is for an element a
 * call such as `.map` repeats, and `definition` for one inside a component that
 * the file uses more than once.
 */
export type LayerScope = "template" | "definition";

/** A property as the engines send it. Catalog details are left out. */
export type WireProperty = {
  name: string;
  value?: Scalar;
  /** Why the property cannot be set: its source, or a reason in words. */
  locked?: string;
  /** Where the source in `locked` is. */
  line?: number;
  /** The property can be set anyway by a command with this scope. */
  unlock?: LayerScope;
  /** What a static `below`, `columns` or `rows` literal consists of. */
  parts?: Part[];
  /** The source of the literal with `parts`. */
  source?: string;
  /** `parts` has one rule that is written without an array around it. */
  single?: boolean;
  /** Only for a component that the catalog does not know. */
  kind?: PropField["kind"];
  options?: readonly string[];
  signed?: boolean;
  required?: boolean;
};

/** Why code decides where an element appears. */
export type Placement = {
  by:
    | "component"
    | "condition"
    | "repeat"
    | "call"
    | "loop"
    | "prop"
    | "variable"
    | "expression"
    | "root";
  /** Such as "Inside a condition (line 12)". */
  reason: string;
  line: number;
};

export type WireLayer = {
  /**
   * Valid for one revision only. `n` and a number for components of the
   * catalog, `x` and a number for the others.
   */
  id: string;
  /** The catalog name, or the tag for a layer that is not in the catalog. */
  name: string;
  line: number;
  /** Position in the source, in UTF-16 units. */
  start: number;
  end: number;
  /** Where the opening tag ends. */
  openingEnd: number;
  depth: number;
  /**
   * Place among the JSX elements of the element around it. Absent when code
   * decides where the element appears, so it cannot be moved or removed.
   */
  index?: number;
  /** Why there is no `index`. */
  placement?: Placement;
  reorderGroup?: string;
  container: boolean;
  /** The text or the most telling property, cut to 40 characters. */
  label?: string;
  /** Applies to every property, also to those that `fields` leaves out. */
  locked?: string;
  /** Opts in to editing all copies of a layer that is locked for that reason. */
  scope?: LayerScope;
  /** A call such as `.map` renders this element any number of times. */
  repeated?: boolean;
  /** An instance of a component of this file, whose name is declared at `definition`. */
  local?: boolean;
  definition?: { line: number; start: number };
  /** An instance of a component from `module`, which the catalog does not know. */
  external?: boolean;
  module?: string;
  /** Has no element of its own on the screen. */
  fragment?: boolean;
  /** Properties that are present in the source. All of them if the catalog does not know the component. */
  fields: WireProperty[];
};
export type SourceProblem = {
  code: "duplicate_id";
  message: string;
  line: number;
  /** The closest layer. */
  layer?: string;
};
/** What the engines send. `expand` turns it into a `Model`. */
export type WireModel = {
  version: 2;
  revision: string;
  file: string;
  layers: WireLayer[];
  problems?: SourceProblem[];
};

export type Property = PropField & Omit<WireProperty, keyof PropField>;
export type Layer = Omit<WireLayer, "fields"> & {
  /** The opening tag. */
  opening: string;
  /** Every property the component has. */
  fields: Property[];
};
export type Model = {
  revision: string;
  layers: Layer[];
  file: string;
  problems?: SourceProblem[];
};

/**
 * An edit of one element. `index` counts the JSX elements directly inside a
 * container before the edit, and means the end when omitted.
 */
export type NodeCommand =
  | {
      type: "set";
      id: string;
      name: string;
      value: Value;
      /** A part of an array or object literal. */
      path?: Path;
      scope?: LayerScope;
    }
  /** Return a property to its default, or remove a member of a `below` rule. */
  | {
      type: "unset";
      id: string;
      name: string;
      path?: Path;
      scope?: LayerScope;
    }
  /**
   * Add or remove a `below` rule or a grid track. `path` leads to a list inside
   * the property, such as the columns of a rule.
   */
  | {
      type: "list";
      id: string;
      name: string;
      op: "insert";
      index?: number;
      value: Value;
      path?: Path;
      scope?: LayerScope;
    }
  | {
      type: "list";
      id: string;
      name: string;
      op: "remove";
      index: number;
      path?: Path;
      scope?: LayerScope;
    }
  /** `name` is a component or the id of a palette item. */
  | { type: "insert"; id: string; name: string; index?: number }
  | { type: "move"; id: string; to: string }
  | { type: "reparent"; id: string; parent: string; index?: number }
  /** Put a new container around an element, or around it and its siblings up to `to`. */
  | { type: "wrap"; id: string; name: string; to?: string }
  /** Remove a container and keep what is inside. */
  | { type: "unwrap"; id: string }
  /** Turn a container of the catalog into another one, with the properties both of them have. */
  | { type: "retag"; id: string; name: string }
  /**
   * Insert elements written as JSX. They can only be catalog components, under their own names,
   * with literal properties.
   */
  | { type: "paste"; id: string; source: string; index?: number }
  | { type: "duplicate"; id: string }
  | { type: "remove"; id: string };
export type EditCommand =
  | NodeCommand
  /** All of the commands or none. Their IDs refer to the source before the batch. */
  | { type: "batch"; commands: EditCommand[] };
export type Command = { revision: string } & (
  | EditCommand
  | { type: "undo" | "redo" }
);
