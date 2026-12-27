import { cssColors } from "../../../../tooling/catalog/colors";
import type { CssSyntax } from "../../../../tooling/catalog";

// Reads one CSS value closely enough to refuse what a browser would ignore. The Rust engine has the same grammar.
type Node = {
  type: "number" | "word" | "hash" | "function" | "list" | "operator" | "text";
  /** The name of a function, the operator, or the text. Empty for parentheses. */
  text: string;
  number: number;
  unit: string;
  inner: Node[];
  /** Whether white space comes before it. */
  gap: boolean;
};

const number = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
const unit = /^(?:[A-Za-z]+|%)/;
// eslint-disable-next-line no-control-regex
const word =
  /^(?:-?[A-Za-z_]|-?[^\u0000-\u007f]|--)(?:[\w-]|[^\u0000-\u007f])*/;
const operators = ",/*+-";

/** The parts of a value, or nothing if it is not one. */
function read(text: string): Node[] | undefined {
  let at = 0;
  function nodes(end: string): Node[] | undefined {
    const found: Node[] = [];
    for (;;) {
      const before = at;
      while (text[at] === " ") at++;
      if (at === text.length) return end ? undefined : found;
      if (text[at] === end) {
        at++;
        return found;
      }
      const node = one(at > before);
      if (!node) return;
      const last = found.at(-1);
      // Two values need something between them.
      if (
        last &&
        !node.gap &&
        last.type !== "operator" &&
        node.type !== "operator"
      )
        return;
      found.push(node);
    }
  }
  function one(gap: boolean): Node | undefined {
    const rest = text.slice(at);
    const node = (type: Node["type"], text: string, length: number): Node => {
      at += length;
      return { type, text, number: 0, unit: "", inner: [], gap };
    };
    const digits = number.exec(rest)?.[0];
    if (digits) {
      const suffix = unit.exec(rest.slice(digits.length))?.[0] ?? "";
      return {
        ...node("number", "", digits.length + suffix.length),
        number: Number(digits),
        unit: suffix,
      };
    }
    const name = word.exec(rest)?.[0];
    if (name === "url" && rest[3] === "(") {
      const end = rest.indexOf(")");
      return end > 4 ? node("function", "url", end + 1) : undefined;
    }
    if (rest[0] === "(" || (name && rest[name.length] === "(")) {
      const found = node("function", name ?? "", (name?.length ?? 0) + 1);
      const inner = nodes(")");
      return inner && { ...found, inner };
    }
    if (name) return node("word", name, name.length);
    if (rest[0] === "[") {
      const found = node("list", "", 1);
      const inner = nodes("]");
      return inner && { ...found, inner };
    }
    if (rest[0] === "#") {
      const digits = /^#[\dA-Za-z]*/.exec(rest)![0];
      return node("hash", digits.slice(1), digits.length);
    }
    if (rest[0] === '"' || rest[0] === "'") {
      const end = rest.indexOf(rest[0], 1);
      return end > 0 ? node("text", rest.slice(1, end), end + 1) : undefined;
    }
    if (operators.includes(rest[0])) return node("operator", rest[0], 1);
  }
  return nodes("");
}

const list = (words: string) => words.split(" ");
const everywhere = list("inherit initial unset revert revert-layer");
const sizes = list("auto none min-content max-content fit-content stretch");
const units = list(
  "px rem em ch ex cap ic lh rlh vw vh vi vb vmin vmax svw svh svi svb svmin svmax lvw lvh lvi lvb lvmin lvmax dvw dvh dvi dvb dvmin dvmax cqw cqh cqi cqb cqmin cqmax pt pc in cm mm Q",
);
const lineStyles = list(
  "none hidden solid dashed dotted double groove ridge inset outset",
);
const colorFunctions = list("rgb rgba hsl hsla hwb lab lch oklab oklch color");
const images = list(
  "url image-set cross-fade linear-gradient radial-gradient conic-gradient repeating-linear-gradient repeating-radial-gradient repeating-conic-gradient",
);
const layerWords = list(
  "center left right top bottom no-repeat repeat repeat-x repeat-y space round cover contain auto fixed scroll local border-box padding-box content-box",
);

const isOperator = (node: Node | undefined, text: string) =>
  node?.type === "operator" && node.text === text;
const isWord = (node: Node, words: readonly string[]) =>
  node.type === "word" && words.includes(node.text);
function split(nodes: readonly Node[], operator: string) {
  const groups: Node[][] = [[]];
  for (const node of nodes)
    if (isOperator(node, operator)) groups.push([]);
    else groups.at(-1)!.push(node);
  return groups;
}
/** `var(--name)` or `env(name)`, with an optional fallback. It can stand for anything. */
function isVariable(node: Node | undefined) {
  if (node?.type !== "function" || !["var", "env"].includes(node.text))
    return false;
  const [name, comma] = node.inner;
  return (
    name?.type === "word" &&
    (node.text === "env" || /^--./.test(name.text)) &&
    (!comma || isOperator(comma, ","))
  );
}

type Quantity = "number" | "length" | "any";
/** What a calculation results in, or nothing if it makes no sense. */
function sum(nodes: readonly Node[]): Quantity | undefined {
  let at = 0;
  function product(): Quantity | undefined {
    let left = quantity(nodes[at++]);
    while (left && nodes[at]?.type === "operator") {
      const operator = nodes[at].text;
      if (operator !== "*" && operator !== "/") break;
      const right = quantity(nodes[at + 1]);
      at += 2;
      if (!right) return;
      if (operator === "/") {
        const by = nodes[at - 1];
        if (right === "length" || (by.type === "number" && !by.number)) return;
      } else if (left === "length" && right === "length") return;
      else if (left === "number" || right === "length") left = right;
    }
    return left;
  }
  let result = product();
  while (result && at < nodes.length) {
    const operator = nodes[at++];
    // `8px -4px` is two values. The operator needs space around it.
    if (!isOperator(operator, "+") && !isOperator(operator, "-")) return;
    if (!operator.gap || !nodes[at]?.gap) return;
    const right = product();
    if (!right) return;
    if (result === "any") result = right;
    else if (right !== "any" && right !== result) return;
  }
  return result;
}
function quantity(node: Node | undefined): Quantity | undefined {
  if (!node) return;
  if (node.type === "number") {
    if (!node.unit) return "number";
    return node.unit === "%" || units.includes(node.unit)
      ? "length"
      : undefined;
  }
  if (isWord(node, ["pi", "e", "infinity"])) return "number";
  if (node.type !== "function") return;
  if (isVariable(node)) return "any";
  if (node.text === "" || node.text === "calc") return sum(node.inner);
  const parts = split(node.inner, ",");
  if (!["min", "max", "clamp"].includes(node.text)) return;
  if (node.text === "clamp" && parts.length !== 3) return;
  let result: Quantity = "any";
  for (const part of parts) {
    const found = sum(part);
    if (!found) return;
    if (result === "any") result = found;
    else if (found !== "any" && found !== result) return;
  }
  return result;
}

function isLength(
  node: Node | undefined,
  words: readonly string[] = [],
): boolean {
  if (!node) return false;
  if (node.type === "word") return words.includes(node.text);
  if (node.type === "number" && !node.unit) return node.number === 0;
  if (node.type === "function" && node.text === "fit-content")
    return (
      words.includes("fit-content") &&
      node.inner.length === 1 &&
      isLength(node.inner[0])
    );
  const found = quantity(node);
  return found === "length" || found === "any";
}

function isColor(node: Node | undefined): boolean {
  if (!node) return false;
  if (node.type === "hash")
    return (
      [3, 4, 6, 8].includes(node.text.length) && /^[\da-fA-F]+$/.test(node.text)
    );
  if (node.type === "word") return cssColors.includes(node.text.toLowerCase());
  if (node.type !== "function") return false;
  if (isVariable(node)) return true;
  const parts = split(node.inner, ",");
  if (node.text === "light-dark")
    return parts.length === 2 && parts.every((p) => isColor(p[0]) && !p[1]);
  if (node.text === "color-mix")
    return (
      parts.length === 3 &&
      !!parts[0][0] &&
      isWord(parts[0][0], ["in"]) &&
      parts.slice(1).every((part) => part.length < 3 && part.some(isColor))
    );
  if (!colorFunctions.includes(node.text)) return false;
  const values = node.inner.filter((n) => n.type !== "operator");
  const channel = (n: Node) =>
    n.type === "number"
      ? ["", "%", "deg", "rad", "grad", "turn"].includes(n.unit)
      : isWord(n, ["none"]) || !!quantity(n);
  // A variable can hold several channels.
  if (values.some(isVariable)) return true;
  // `rgb(from red r g b)` and `color(display-p3 1 0 0)` have names in them.
  const [first] = values;
  if (first?.type === "word" && first.text !== "none")
    return first.text === "from"
      ? isColor(values[1]) && values.length > 4
      : node.text === "color" &&
          values.length >= 4 &&
          values.slice(1).every(channel);
  return (
    node.text !== "color" &&
    (values.length === 3 || values.length === 4) &&
    values.every(channel)
  );
}

function isBackground(nodes: readonly Node[]) {
  return split(nodes, ",").every(
    (layer) =>
      layer.some(
        (n) =>
          isColor(n) ||
          isWord(n, ["none"]) ||
          (n.type === "function" && images.includes(n.text)),
      ) &&
      layer.every(
        (n) =>
          isColor(n) ||
          (n.type === "function" &&
            images.includes(n.text) &&
            (n.text === "url" || n.inner.length > 0)) ||
          isWord(n, ["none", ...layerWords]) ||
          isOperator(n, "/") ||
          isLength(n),
      ),
  );
}

function isBorder(nodes: readonly Node[]) {
  let [widths, styles, colors] = [0, 0, 0];
  for (const node of nodes)
    if (isWord(node, lineStyles)) styles++;
    else if (!isVariable(node) && isLength(node, ["thin", "medium", "thick"]))
      widths++;
    else if (isColor(node)) colors++;
    else return false;
  // A variable counts as a color but can stand for any of them.
  return nodes.length <= 3 && widths <= 1 && styles <= 1 && colors <= 3;
}

const isPositive = (node: Node | undefined) =>
  !!node &&
  (node.type === "number"
    ? !node.unit && node.number > 0
    : ["number", "any"].includes(quantity(node) ?? ""));
function isRatio(nodes: readonly Node[]) {
  const [first, ...rest] = nodes;
  const numbers = first && isWord(first, ["auto"]) ? rest : nodes;
  if (!numbers.length) return true;
  return (
    isPositive(numbers[0]) &&
    (numbers.length === 1 ||
      (numbers.length === 3 &&
        isOperator(numbers[1], "/") &&
        isPositive(numbers[2])))
  );
}

const trackWords = list("auto min-content max-content");
function isBreadth(node: Node | undefined) {
  return (
    isLength(node, trackWords) ||
    (node?.type === "number" && node.unit === "fr" && node.number >= 0)
  );
}
function isTracks(nodes: readonly Node[]): boolean {
  return (
    nodes.some((n) => n.type !== "list") &&
    nodes.every((node) => {
      if (node.type === "list")
        return node.inner.every((n) => n.type === "word");
      if (node.type !== "function" || isVariable(node)) return isBreadth(node);
      const parts = split(node.inner, ",");
      if (node.text === "fit-content")
        return node.inner.length === 1 && isLength(node.inner[0]);
      if (node.text === "minmax")
        return (
          parts.length === 2 && parts.every((p) => isBreadth(p[0]) && !p[1])
        );
      if (node.text !== "repeat") return isBreadth(node);
      const [count, tracks] = parts;
      return (
        parts.length === 2 &&
        count.length === 1 &&
        (isWord(count[0], ["auto-fill", "auto-fit"]) ||
          isVariable(count[0]) ||
          (count[0].type === "number" &&
            !count[0].unit &&
            count[0].number >= 1 &&
            Number.isInteger(count[0].number))) &&
        isTracks(tracks)
      );
    })
  );
}

/** Whether a browser would accept the text for a property with this syntax. */
export function isCss(
  text: string,
  syntax: CssSyntax,
  { values, signed = false }: { values?: number; signed?: boolean } = {},
) {
  // `SectionGroup` reads these itself, so not even `inherit` is one.
  if (syntax === "fractions")
    return text
      .split(/ +/)
      .every((part) => /^\d+(\.\d+)?fr$/.test(part) && parseFloat(part) > 0);
  const nodes = read(text);
  if (!nodes?.length) return false;
  if (
    !signed &&
    (syntax === "length" || syntax === "tracks") &&
    nodes.some((n) => n.type === "number" && n.number < 0)
  )
    return false;
  if (nodes.length === 1 && isWord(nodes[0], everywhere)) return true;
  switch (syntax) {
    case "length":
      // A length without a unit is a number, not text.
      if (nodes.length === 1 && nodes[0].type === "number" && !nodes[0].unit)
        return false;
      return (
        nodes.length <= (values ?? 1) &&
        nodes.every((n) =>
          isLength(n, values === undefined ? sizes : signed ? ["auto"] : []),
        )
      );
    case "color":
      return nodes.length === 1 && isColor(nodes[0]);
    case "background":
      return isBackground(nodes);
    case "border":
      return isBorder(nodes);
    case "ratio":
      return isRatio(nodes);
    case "tracks":
      return (
        (nodes.length === 1 && isWord(nodes[0], ["none"])) ||
        (nodes[0].type === "word" && nodes[0].text === "subgrid"
          ? nodes.slice(1).every((n) => n.type === "list")
          : isTracks(nodes))
      );
  }
}

/** The largest number an edit writes, far beyond any screen. */
export const largest = 100_000;
const hasExtreme = (nodes: readonly Node[]): boolean =>
  nodes.some((n) => Math.abs(n.number) > largest || hasExtreme(n.inner));
/** Whether CSS has a number no layout can mean, such as `1e9px`. */
export const isExtreme = (text: string) => hasExtreme(read(text) ?? []);

/** What to type instead. */
export const cssHints: Record<CssSyntax, string> = {
  length: "Use a length such as 12px, 50% or calc(100% - 8px).",
  color: "Use a color such as #1a73e8, rgb(26 115 232) or var(--name).",
  background: "Use a color such as #1a73e8, or a gradient.",
  border: "Use a border such as 1px solid #1a73e8.",
  ratio: "Use a ratio such as 16 / 9.",
  tracks: "Use tracks such as 1fr 2fr, 240px or minmax(0, 1fr).",
  fractions: "Use shares of the width such as 2fr 3fr.",
};
