import type { ListValue } from "../../../../tooling/catalog";
import { rewriteAttribute } from "./text";

export type Value = string | number | boolean;
/** An array or an object of literals. */
type Nested = ListValue | Value;

const count = (text: string, quote: string) => text.split(quote).length - 1;
/**
 * The quotes around a string that Prettier picks: the usual ones, unless the
 * others need fewer escapes.
 */
const quoteFor = (value: string, usual: string) => {
  const other = usual === '"' ? "'" : '"';
  return count(value, usual) > count(value, other) ? other : usual;
};
/** The usual quotes of a file, given the ones around a string of it. */
const usualQuote = (quote: string, old: string) =>
  quote === "'" && quoteFor(old, '"') === "'" ? '"' : quote;

/** A string in JavaScript. `old` is the string it replaces and its quote. */
export function printString(
  value: string,
  old?: { quote: string; value: string },
) {
  const quote = quoteFor(value, old ? usualQuote(old.quote, old.value) : '"');
  const text = JSON.stringify(value).slice(1, -1);
  return quote === '"'
    ? `"${text}"`
    : `'${text.replace(/\\(.)|'/g, (found, escaped) =>
        found === "'" ? "\\'" : escaped === '"' ? '"' : found,
      )}'`;
}

export const printNumber = (value: number) =>
  JSON.stringify(value).replace("e+", "e");
const printScalar = (value: Value) =>
  typeof value === "string"
    ? printString(value)
    : typeof value === "number"
      ? printNumber(value)
      : String(value);

/** Text that JSX would read differently without quotes. */
export const printExpression = (value: string) => `{${printString(value)}}`;

/**
 * The value of an attribute between quotes, or an expression when that cannot
 * hold it. `old` is what was between the quotes, which keeps its spelling.
 */
export function printAttribute(
  value: Value,
  old?: { quote: string; raw: string },
) {
  if (typeof value !== "string") return `{${printScalar(value)}}`;
  const raw = rewriteAttribute(old?.raw ?? "", value);
  if (raw === undefined) return printExpression(value);
  const plain = (text: string) =>
    text.replaceAll("&quot;", '"').replaceAll("&apos;", "'");
  const text = plain(raw);
  const quote = quoteFor(
    text,
    old ? usualQuote(old.quote, plain(old.raw)) : '"',
  );
  const escaped = quote === '"' ? "&quot;" : "&apos;";
  return quote + text.replaceAll(quote, escaped) + quote;
}

/** A literal that is already inside an expression. */
export const printLiteral = (
  value: Value,
  old?: { quote: string; value: string },
) => (typeof value === "string" ? printString(value, old) : printScalar(value));

/** The name of a member of an object. Prettier leaves the quotes of rare letters. */
export const printName = (name: string) =>
  /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(name) &&
  !/[^\0-\uffff]/u.test(name)
    ? name
    : printString(name);
/** An array or object literal on one line. */
export function printNested(value: Nested): string {
  if (Array.isArray(value)) return `[${value.map(printNested).join(", ")}]`;
  if (typeof value !== "object") return printScalar(value);
  const members = Object.entries(value).map(
    ([name, member]) => `${printName(name)}: ${printNested(member)}`,
  );
  return members.length ? `{ ${members.join(", ")} }` : "{}";
}
