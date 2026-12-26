export type Token = { text: string; kind?: Kind };
export type Kind = "comment" | "string" | "number" | "keyword" | "tag" | "attr";

const pattern = new RegExp(
  [
    /(?<comment>\/\*[\s\S]*?\*\/|(?<![:\w])\/\/.*)/,
    /(?<string>"[^"\n]*"|(?<=[=({[,:\s])'[^'\n]*'|`[^`]*`)/,
    /(?<tag><\/?[A-Za-z][\w.]*|\/?>)/,
    /(?<attr>(?<=\s)[a-zA-Z][\w-]*(?=\s?=[{"']))/,
    /\b(?<keyword>import|from|export|default|function|return|const|let|if|else|type|new|await|async|true|false|null|undefined)\b/,
    /(?<number>(?<![\w#])\d+(?:\.\d+)?\b)/,
  ]
    .map((part) => part.source)
    .join("|"),
  "g",
);

/** Enough of TSX to scan by eye. This view never drives an edit. */
export function highlightLines(source: string): Token[][] {
  const lines: Token[][] = [[]];
  const push = (text: string, kind?: Kind) =>
    text.split("\n").forEach((part, index) => {
      if (index) lines.push([]);
      if (part) lines.at(-1)!.push({ text: part, kind });
    });
  let last = 0;
  for (const match of source.matchAll(pattern)) {
    push(source.slice(last, match.index));
    const kind = Object.entries(match.groups!).find(([, v]) => v)?.[0] as Kind;
    push(match[0], kind);
    last = match.index + match[0].length;
  }
  push(source.slice(last));
  return lines;
}
