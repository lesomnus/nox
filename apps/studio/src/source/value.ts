import type {
  CssSyntax,
  Property,
  PropField,
  Value as AnyValue,
} from "../../../../tooling/catalog";
import { themeTokens } from "../../../../src/primitives/tokens";
import { cssHints, isCss, isExtreme, largest } from "./css";
import type { Value } from "./print";

// A lone surrogate cannot be stored in a UTF-8 file.
export const illFormed = /\p{Surrogate}/u;

// eslint-disable-next-line no-control-regex
const unsafeCss = /[;{}<>\\\u0000-\u001f\u007f\u2028\u2029]/;

/** The CSS a property takes as a string, if any. */
export const syntaxOf = (field: PropField): CssSyntax | undefined =>
  "tracks" in field && field.tracks
    ? "tracks"
    : field.fractions
      ? "fractions"
      : field.css
        ? (field.syntax ?? (field.kind === "color" ? "color" : "length"))
        : undefined;

/** Text that is one CSS value of the right type. A mistyped token such as `2xl` is not. */
const isValidCss = (value: string, field: PropField) => {
  const syntax = syntaxOf(field);
  return (
    !!syntax &&
    value !== "" &&
    value === value.trim() &&
    value.length <= 256 &&
    !unsafeCss.test(value) &&
    isCss(value, syntax, field)
  );
};

/** Whether a property takes a literal. The Rust engine has the same rules. */
export function valid(
  field: PropField | Property,
  value: unknown,
): value is Value {
  if (typeof value === "string") {
    if (illFormed.test(value)) return false;
    if (field.kind === "text") return value.length <= 512;
    if (field.kind === "boolean" || field.kind === "breakpoints") return false;
    return (
      (field.kind === "choice" && field.options.includes(value)) ||
      !!field.keywords?.includes(value) ||
      !!(field.tokens && Object.hasOwn(themeTokens[field.tokens], value)) ||
      isValidCss(value, field)
    );
  }
  if (typeof value === "boolean") return field.kind === "boolean";
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    (field.kind === "number" || field.kind === "space") &&
    (!!field.signed || value >= (field.min ?? 0)) &&
    (field.min === undefined || Number.isInteger(value))
  );
}

/**
 * Whether an edit should not write a value, although the property takes it. The
 * numbers of a component of the app can mean anything.
 */
const isTooLarge = (field: PropField | Property, value: Value) =>
  typeof value === "number"
    ? !!field.unit && Math.abs(value) > largest
    : typeof value === "string" &&
      field.kind !== "text" &&
      isValidCss(value, field) &&
      isExtreme(value);

const inPixels = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)px$/;
/** `10px` as the number 10 where numbers are pixels. */
export const inNumbers = (field: PropField, value: AnyValue): AnyValue => {
  if (field.unit !== "px" || typeof value !== "string") return value;
  const [, digits] = inPixels.exec(value) ?? [];
  return digits === undefined ? value : Number(digits);
};

/** What the types of the app say about a number. A file that has another one still shows it. */
export function outside(field: PropField | Property, value: AnyValue) {
  if (typeof value !== "number") return;
  if (field.kind !== "number" && field.kind !== "space") return;
  const { allowed, limits: { min, max } = {} } = field;
  if (allowed && !allowed.includes(value))
    return `Use ${allowed.join(" or ")}.`;
  if (
    (min === undefined || value >= min) &&
    (max === undefined || value <= max)
  )
    return;
  if (min === undefined) return `Use a number up to ${max}.`;
  return max === undefined
    ? `Use a number from ${min}.`
    : `Use a number from ${min} to ${max}.`;
}

/** Why a property does not take a value, for the person who typed it. */
export function problem(
  field: PropField | Property,
  value: AnyValue,
):
  | { code: "invalid_css" | "invalid_value" | "out_of_range"; message: string }
  | undefined {
  const syntax = syntaxOf(field);
  const message = outside(field, value);
  if (message) return { code: "invalid_value", message };
  if (valid(field, value))
    return isTooLarge(field, value)
      ? {
          code: "out_of_range",
          message: `Use a number up to ${largest.toLocaleString("en-US")}.`,
        }
      : undefined;
  return typeof value === "string" && syntax
    ? { code: "invalid_css", message: cssHints[syntax] }
    : {
        code: "invalid_value",
        message: "This value is not allowed for the property.",
      };
}
