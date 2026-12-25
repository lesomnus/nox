/**
 * The result of simple math such as `8+8` or `(100-4)/3`. Undefined for anything else, also for a
 * plain number.
 */
export function calculate(text: string): number | undefined {
  const source = text.replace(/\s+/g, "");
  if (!/^[\d.+\-*/()]+$/.test(source) || !/[\d)][+\-*/]/.test(source)) return;
  const tokens = source.match(/\d+\.?\d*|\.\d+|[+\-*/()]/g) ?? [];
  if (tokens.join("") !== source) return;
  let at = 0;
  // Unary signs bind tighter than any operator between two numbers.
  const factor = (): number => {
    const token = tokens[at++];
    if (token === "-") return -factor();
    if (token === "+") return factor();
    if (token !== "(") return token === undefined ? NaN : Number(token);
    const value = sum();
    return tokens[at++] === ")" ? value : NaN;
  };
  const product = () => {
    let value = factor();
    while (tokens[at] === "*" || tokens[at] === "/")
      value = tokens[at++] === "*" ? value * factor() : value / factor();
    return value;
  };
  const sum = (): number => {
    let value = product();
    while (tokens[at] === "+" || tokens[at] === "-")
      value = tokens[at++] === "+" ? value + product() : value - product();
    return value;
  };
  const result = sum();
  return at === tokens.length && Number.isFinite(result) ? result : undefined;
}
