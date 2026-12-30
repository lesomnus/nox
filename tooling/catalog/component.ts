import type { Fields, KeysOf, PropField } from "./fields";

export type Category =
  | "Layout"
  | "Text"
  | "Media"
  | "Controls"
  | "Navigation"
  | "Sections"
  | "Data"
  | "Discussion";

/** A place that holds other elements. */
export type Slot = {
  /**
   * `any` content, or a list of allowed catalog names, HTML tags such as
   * `input`, and `text` for literal text.
   */
  accepts: "any" | readonly string[];
  /** Catalog names of what it is made for, the usual one first. It takes the others as well. */
  suits?: readonly string[];
  required?: boolean;
  /** Fewest and most direct children. */
  min?: number;
  max?: number;
};
/** A value the application supplies. The type is documentation for people. */
export type Binding = { type: string; required?: boolean };
/** A callback the application connects. */
export type EventBinding = { signature: string; required?: boolean };

export type ComponentInfo = {
  /** Stable identity. It survives a rename of the export. */
  id: string;
  /** Export name. */
  name: string;
  /** Import path. */
  from: "@lesomnus/nox";
  category: Category;
  /** Static values a designer edits. */
  props: Readonly<Record<string, PropField>>;
  /** `children` and element-valued props. */
  slots: Readonly<Record<string, Slot>>;
  bindings: Readonly<Record<string, Binding>>;
  events: Readonly<Record<string, EventBinding>>;
  /** Public props left out on purpose, so a new prop is noticed. */
  omitted: readonly string[];
  /** The only components that can directly contain this one. */
  parents?: readonly string[];
  /** Takes pointer or keyboard input, so it cannot contain another control. */
  interactive?: boolean;
  /** Usually holds controls, so it cannot be inside of one either. */
  controls?: boolean;
  /** Storybook id of an example. */
  example: string;
};

type Definition<P> = {
  id: string;
  category: Category;
  props?: Fields<P>;
  slots?: { [K in KeysOf<P> & string]?: Slot };
  bindings?: { [K in KeysOf<P> & string]?: Binding };
  events?: { [K in KeysOf<P> & string]?: EventBinding };
  omitted?: readonly (KeysOf<P> & string)[];
  parents?: readonly string[];
  interactive?: boolean;
  controls?: boolean;
  example: string;
};

/** Checks every key against the component's public props. */
export const define =
  <P>() =>
  <const D extends Definition<P>>(definition: D): D =>
    definition;
