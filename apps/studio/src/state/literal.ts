const scalar =
  /(?:-?(?:\d[\d_]*\.?\d*|\.\d+)(?:e[+-]?\d+)?|true|false|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')(?![\w$.])/iy;
const key =
  /(?:[\p{ID_Start}$_][\p{ID_Continue}$]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')\s*:/uy;

/** Where a value without code in it ends, or -1. Arrays and objects can hold others. */
function literalEnd(text: string, from: number): number {
  const skip = (at: number) => at + /^\s*/.exec(text.slice(at))![0].length;
  let at = skip(from);
  const open = text[at];
  if (open !== "[" && open !== "{") {
    scalar.lastIndex = at;
    return scalar.test(text) ? scalar.lastIndex : -1;
  }
  const close = open === "[" ? "]" : "}";
  for (at = skip(at + 1); text[at] !== close; ) {
    if (open === "{") {
      key.lastIndex = at;
      if (!key.test(text)) return -1;
      at = key.lastIndex;
    }
    at = literalEnd(text, at);
    if (at < 0) return -1;
    at = skip(at);
    if (text[at] === ",") at = skip(at + 1);
    else if (text[at] !== close) return -1;
  }
  return at + 1;
}

/** Whether the source of a value is nothing but strings, numbers, booleans, arrays and objects. */
export function isLiteral(text: string) {
  const end = literalEnd(text, 0);
  return end >= 0 && !text.slice(end).trim();
}
