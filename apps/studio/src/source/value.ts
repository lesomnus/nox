import type { Property } from "../../../../tooling/catalog";
import { themeTokens } from "../../../../src/primitives/tokens";
import type { Value } from "./print";

// A lone surrogate cannot be stored in a UTF-8 file.
export const illFormed = /\p{Surrogate}/u;

const unsafeCss = /[;{}<>\\\u0000-\u001f\u007f\u2028\u2029]/;
const digits = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const word = /^[A-Za-z-]+$/;
const dimension = /^[+-]?(?:\d+\.?\d*|\.\d+)([A-Za-z]+)$/;
const units =
  "px rem em ch ex lh rlh vw vh vi vb vmin vmax svw svh lvw lvh dvw dvh cqw cqh cqi cqb fr pt pc in cm mm".split(
    " ",
  );
const cssWords = [
  "auto",
  "none",
  "min-content",
  "max-content",
  "fit-content",
  "inherit",
  "initial",
  "unset",
];
/**
 * Text that could be one CSS value. A single word such as `medium` or `2xl` is
 * usually a mistyped token, so only color names, common sizes and known units pass.
 */
const isCss = (value: string, color: boolean) =>
  value !== "" &&
  value === value.trim() &&
  value.length <= 256 &&
  !unsafeCss.test(value) &&
  // A length without a unit is a number, not text.
  !digits.test(value) &&
  units.includes(dimension.exec(value)?.[1] ?? "px") &&
  (color || !word.test(value) || cssWords.includes(value));

/** Whether a property takes a literal. The Rust engine has the same rules. */
export function valid(field: Property, value: unknown): value is Value {
  if (typeof value === "string") {
    if (illFormed.test(value)) return false;
    if (field.kind === "text") return value.length <= 512;
    if (field.kind === "boolean" || field.kind === "breakpoints") return false;
    return (
      (field.kind === "choice" && field.options.includes(value)) ||
      !!field.keywords?.includes(value) ||
      (!!field.tokens && Object.hasOwn(themeTokens[field.tokens], value)) ||
      (!!field.css && isCss(value, field.kind === "color"))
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
