import { themeTokens, type ThemeTokenKind } from "../../src/primitives/tokens";

/** Facts about a prop beyond how to edit it. */
type Details = {
  /** Value in effect when the prop is omitted. Absent when nothing is applied. */
  default?: string | number | boolean;
  /** Something is applied then that only running the code tells. */
  coded?: boolean;
  /** `px` lengths, unitless `ratio` factors and integer `count` values. */
  unit?: "px" | "ratio" | "count";
  /** Token names accepted besides the kind's own values. */
  tokens?: ThemeTokenKind;
  /** Special string values, such as `fill` and `hug` for a size. */
  keywords?: readonly string[];
  /** Any CSS value for this property is also accepted as a string. */
  css?: boolean;
  /** What that CSS has to be. A color for the `color` kind and a length otherwise. */
  syntax?: CssSyntax;
  /**
   * The most lengths a property such as `padding` takes. It has no size of its own then, so words
   * such as `none` mean nothing, and `auto` only something for a margin. Default: one size.
   */
  values?: number;
  /** Also accepts a CSS track list or an array of pixels and CSS tracks. */
  tracks?: boolean;
  /**
   * Also accepts a list of tracks in `fr` as a string, and no other CSS. It goes without `css`: an
   * older Studio that reads this catalog takes numbers only then, and nothing that would throw.
   */
  fractions?: boolean;
  /** Negative numbers are meaningful. */
  signed?: boolean;
  /** Can be overridden in the component's `below` rules. */
  responsive?: boolean;
  required?: boolean;
  /** Also accepts elements. */
  slot?: boolean;
  /** The only components of the catalog that fit into a slot. */
  accepts?: readonly string[];
  /** It only changes how the component looks, where neither its kind nor its options tell. */
  look?: true;
  /** What the comment in the source says about it. */
  description?: string;
  /** Not to be used any more, and why. */
  deprecated?: string | true;
};
export type CssSyntax =
  | "length"
  | "color"
  | "background"
  | "border"
  | "ratio"
  | "tracks"
  | "fractions";

export type Field = Details &
  (
    | { kind: "text" }
    | {
        kind: "number" | "space";
        /** For whole numbers. */
        min?: number;
        /** Bounds for any number. */
        limits?: { min?: number; max?: number };
        /** The only numbers it takes. */
        allowed?: readonly number[];
      }
    | { kind: "choice"; options: readonly string[] }
    | { kind: "boolean" }
  );

/** Fields for controls the first inspector does not have. */
export type RichField = Details &
  /** An element of HTML does not know the tokens. */
  (| { kind: "color"; tokens?: "color"; min?: undefined }
    | {
        /** An object of CSS properties. */
        kind: "style";
        fields: Readonly<Record<string, Field | RichField>>;
        min?: undefined;
      }
    | {
        /** One rule or an array of `{ width, ...overrides }`. */
        kind: "breakpoints";
        fields: Readonly<Record<string, Field>>;
        min?: undefined;
      }
    | {
        /** An object that the file holds as a literal. */
        kind: "object";
        fields: Readonly<Record<string, PropField>>;
        /** What a member can be whose name the catalog does not know, such as another emoji. */
        rest?: PropField;
        /** Something it needs can only come from code. */
        partial?: boolean;
        /**
         * One of several objects, which the value of the member `by` tells apart. `fields` has the
         * members of all of them then, except those that differ too much from one to the other. An
         * object takes the members of its own variant only.
         */
        variants?: { by: string; cases: readonly Variant[] };
        min?: undefined;
      }
    | { kind: "list"; item: PropField; min?: undefined }
    /** Takes elements and no text. */
    | { kind: "slot"; min?: undefined }
    /** A function, which only code can give. */
    | {
        kind: "function";
        /** It has to return something, so a handler that does not would be an error. */
        returns?: true;
        /** Its type as TypeScript writes it. */
        signature?: string;
        min?: undefined;
      }
  );
export type PropField = Field | RichField;
export type Variant = {
  value: string | number | boolean;
  fields: Readonly<Record<string, PropField>>;
  partial?: boolean;
};

/**
 * Whether a member that `rest` is about can have this name. Digits would be the place in a list, and
 * a slash ends a name in a path.
 */
export const isRestName = (name: string) =>
  name.length > 0 &&
  name.length <= 32 &&
  !/[\0- /]|^\d+$|^__proto__$/.test(name);
/** What a member of an object is, by its name. */
export const memberOf = (
  field: PropField,
  name: string,
): PropField | undefined =>
  field.kind !== "object"
    ? undefined
    : Object.hasOwn(field.fields, name)
      ? field.fields[name]
      : isRestName(name)
        ? field.rest
        : undefined;

/** Props of every member of a union, not only the shared ones. */
export type KeysOf<T> = T extends unknown ? keyof T : never;
export type Fields<T> = { [K in KeysOf<T> & string]?: PropField };

export const tokenNames = (kind: ThemeTokenKind) =>
  Object.keys(themeTokens[kind]);

export const text = { kind: "text" } as const;
/** Text in a prop that also takes elements. */
export const slotText = { kind: "text", slot: true } as const;
export const flag = { kind: "boolean", default: false } as const;
/** A flag that says how the component looks, and not what it does. */
export const looks = { ...flag, look: true } as const;
export const on = { kind: "boolean", default: true } as const;
export const pixels = { kind: "number", unit: "px" } as const;
export const length = { ...pixels, css: true } as const;
export const ratio = { kind: "number", unit: "ratio" } as const;
export const count = { kind: "number", unit: "count", min: 1 } as const;
export const space = {
  kind: "space",
  unit: "px",
  tokens: "space",
  css: true,
} as const;
/** Lengths for the sides or axes of a box. */
export const sides = { ...space, values: 4 } as const;
export const axes = { ...space, values: 2 } as const;
export const color = { kind: "color", tokens: "color", css: true } as const;
export const background = { ...color, syntax: "background" } as const;
export const border = { ...color, syntax: "border" } as const;
export const size = { ...length, keywords: ["fill", "hug"] } as const;
export const radius = { ...length, tokens: "radius", values: 4 } as const;
export const choice = (...options: string[]) =>
  ({ kind: "choice", options }) as const;
export const responsive = <T extends PropField>(field: T) => ({
  ...field,
  responsive: true as const,
});
export const required = <T extends PropField>(field: T) => ({
  ...field,
  required: true as const,
});

/** Limits and placement that every element of a layout has. */
const selfAlign = choice("start", "center", "end", "stretch", "baseline");
export const bounds = {
  minWidth: length,
  maxWidth: length,
  minHeight: length,
  maxHeight: length,
} as const;
export const placement = {
  grow: ratio,
  shrink: ratio,
  basis: space,
  alignSelf: selfAlign,
  justifySelf: choice("start", "center", "end", "stretch"),
} as const;
