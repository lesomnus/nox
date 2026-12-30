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
  /** What a static `below`, `columns`, `rows` or `style` literal consists of. */
  parts?: Part[];
  /** The source of the literal with `parts`. */
  source?: string;
  /** `parts` has one rule that is written without an array around it. */
  single?: boolean;
  /**
   * The place of a text among the children the way `Layer.index` counts them, if it is not the
   * number in the name. That one counts the spaces between elements as well.
   */
  place?: number;
  /** Only for a component that the catalog does not know. */
  kind?: PropField["kind"];
  options?: readonly string[];
  signed?: boolean;
  required?: boolean;
  slot?: boolean;
  /** What applies as long as nobody sets it. */
  default?: string | number | boolean;
  /** Something applies then that only running the code tells. */
  coded?: boolean;
  /**
   * The property of an element whose type it has, such as `Text.weight` or `button.type`. The
   * catalog has the rest about it.
   */
  like?: string;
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
    | "drawing"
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
   * catalog, `h` for an element of HTML and `x` for the others.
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
   * Place among the children of the element around it. A child is an element, a
   * text, or the braces around code that shows one element or nothing, such as
   * `{open && <Text />}`, which moves together with its condition. Absent when
   * code decides where the element appears, so it cannot be moved.
   */
  index?: number;
  /**
   * The property of the element around it that it is the value of, such as `icon`, if the whole
   * value shows this one element or nothing.
   */
  prop?: string;
  /** The code that decides where or when the element appears. */
  placement?: Placement;
  /**
   * There is no `index`, but `remove` works. It leaves `null` in the branch of a
   * condition.
   */
  removable?: boolean;
  /** What the layer would have if it was not repeated, for commands with this `scope`. */
  scoped?: {
    scope: LayerScope;
    index?: number;
    prop?: string;
    reorderGroup?: string;
    container?: boolean;
    removable?: boolean;
    /** The commands about its place concern the whole list, since a list has one element per item. */
    list?: boolean;
  };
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
  /** The `id` of the component if it is one of the app that an editor offers. */
  project?: string;
  /** An element of HTML. Its `name` is the tag. */
  html?: boolean;
  /** An element of HTML in a file that uses Nox, and with it the variables of its theme. */
  themed?: boolean;
  /** A part of an `<svg>`. It can be selected, and only the source changes it. */
  drawing?: boolean;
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
/** A component that the file declares, whether something here uses it or not. */
export type SourceComponent = {
  name: string;
  line: number;
  /** Where its name is. A layer that uses it has the same `definition.start`. */
  start: number;
  /** Where its code ends. */
  end: number;
  /** Not inside of other code, so it can be shown on its own. */
  top?: boolean;
  /** The names other files import it by. */
  exports?: string[];
};
/** What the engines send. `expand` turns it into a `Model`. */
export type WireModel = {
  version: 2;
  revision: string;
  file: string;
  layers: WireLayer[];
  /** The screen shows nothing yet. Commands can name what it shows `root`. */
  empty?: boolean;
  problems?: SourceProblem[];
  /** In the order of the source. */
  components?: SourceComponent[];
};

export type Property = PropField &
  Omit<WireProperty, keyof PropField> & {
    /** The layer that is the value of the property. */
    filled?: string;
    /** The class that says the value, instead of the property itself. */
    utility?: string;
    /** What the names of colors stand for. */
    palette?: Readonly<Record<string, string>>;
  };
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
  empty?: boolean;
  problems?: SourceProblem[];
  components?: SourceComponent[];
};

/**
 * An edit of one element. `index` counts the children of a container the way
 * `Layer.index` does, before the edit, and means the end when omitted. `scope`
 * opts in to changing every copy of a layer with that scope.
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
   * Add and remove some classes of an element, whatever else is in its `className` by then. The
   * added ones take the place of the first removed one that is there, or go to the end.
   */
  | {
      type: "class";
      id: string;
      add?: readonly string[];
      remove?: readonly string[];
      scope?: LayerScope;
    }
  /**
   * Add or remove a `below` rule, a grid track or an item of a list. `path` leads to a list inside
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
  /** Put the item at `index` where the one at `to` is now. */
  | {
      type: "list";
      id: string;
      name: string;
      op: "move";
      index: number;
      to: number;
      path?: Path;
      scope?: LayerScope;
    }
  /**
   * `name` is a component or the id of a palette item. With `slot` it becomes the value of that
   * property, instead of what is there.
   */
  | {
      type: "insert";
      id: string;
      name: string;
      index?: number;
      slot?: string;
      scope?: LayerScope;
    }
  | { type: "move"; id: string; to: string; scope?: LayerScope }
  | {
      type: "reparent";
      id: string;
      parent: string;
      index?: number;
      /** The property to put it into, which has to be empty. */
      slot?: string;
      scope?: LayerScope;
    }
  /**
   * Put a new container around an element, or around it and its siblings up to `to`. `source` is
   * that container as JSX, without children, if it should not start like in the palette.
   */
  | {
      type: "wrap";
      id: string;
      name: string;
      source?: string;
      to?: string;
      scope?: LayerScope;
    }
  /** Remove a container and keep what is inside. */
  | { type: "unwrap"; id: string; scope?: LayerScope }
  /** Turn a container of the catalog into another one, with the properties both of them have. */
  | { type: "retag"; id: string; name: string; scope?: LayerScope }
  /**
   * Makes an element, or it and its siblings up to `to`, a component with this name. It goes into
   * the same file, or is imported from `module`, a file next to this one that has it already.
   */
  | {
      type: "extract";
      id: string;
      name: string;
      to?: string;
      module?: string;
      scope?: LayerScope;
    }
  /**
   * Makes a value of an element a property of the component around it, called `as`, which is the
   * same as long as nobody passes another one. With `children` as both names it is what is inside
   * of the element.
   */
  | {
      type: "expose";
      id: string;
      name: string;
      as: string;
      scope?: LayerScope;
    }
  /**
   * Insert elements written as JSX. They can only be catalog components, under their own names,
   * with literal properties.
   */
  | {
      type: "paste";
      id: string;
      source: string;
      index?: number;
      /** Several elements become one fragment. */
      slot?: string;
      scope?: LayerScope;
    }
  | { type: "duplicate"; id: string; scope?: LayerScope }
  | { type: "remove"; id: string; scope?: LayerScope }
  /**
   * Give the static IDs of an element that another one has already a new number. References next
   * to it follow. Solves a `duplicate_id`.
   */
  | { type: "renumber"; id: string }
  /**
   * Only for a style sheet: makes a rule for a class if there is none in this media query, or in
   * none without `query`. `id` is the class with its dot, such as `.card`, and `query` is what
   * follows `@media`. With `name` the rule says this value then.
   */
  | {
      type: "rule";
      id: string;
      query?: string;
      name?: string;
      value?: Value;
    };
export type EditCommand =
  | NodeCommand
  /** All of the commands or none. Their IDs refer to the source before the batch. */
  | { type: "batch"; commands: EditCommand[] };
export type Command = { revision: string } & (
  | EditCommand
  | { type: "undo" | "redo" }
);
