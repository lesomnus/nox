// Characters that would be read as markup or need an escape. Tabs and line breaks are control characters.
const control = "\\u0000-\\u001f\\u007f\\u2028\\u2029";
const unsafeText = new RegExp(`[{}<>&${control}]`);
const unsafeAttribute = new RegExp(`[\\\\&${control}]`);
const unsafeString = new RegExp(`[\\\\${control}]`);

export type Value = string | number | boolean;

export function printContent(value: string) {
  return value && value === value.trim() && !unsafeText.test(value)
    ? value
    : `{${JSON.stringify(value)}}`;
}

// A whole attribute initializer, such as "md" or {8}. The current quote style wins when it can hold the value.
export function printAttribute(value: Value, quote = '"') {
  if (typeof value === "string" && !unsafeAttribute.test(value))
    for (const q of [quote, '"']) if (!value.includes(q)) return q + value + q;
  return `{${JSON.stringify(value)}}`;
}

// A literal that is already inside an expression.
export function printLiteral(value: Value, quote = '"') {
  return typeof value === "string" &&
    !unsafeString.test(value) &&
    !value.includes(quote)
    ? quote + value + quote
    : JSON.stringify(value);
}
