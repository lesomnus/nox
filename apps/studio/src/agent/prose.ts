import type { ChatPart, ChatTurn } from "../client";

/** Whether every `**` and backtick has its partner. */
const whole = (text: string) =>
  text.split("**").length % 2 === 1 && text.split("`").length % 2 === 1;

/** The first sentence of a text with its Markdown, and whether there is more after it. */
export function firstSentence(text: string) {
  const all = text.trim();
  const [block] = all.split(/\n\s*\n|\n(?=\s*(?:[-*|>#]|\d+[.)]\s|```))/);
  let first = "";
  // “e.g.” ends no sentence, and neither does the point in `Card.save`.
  for (const piece of block.split(
    /(?<=[.!?…]["'”’)*`]*)(?<!\b(?:e\.g|i\.e|etc|vs)\.)\s+|(?<=[。！？])/,
  )) {
    first += (first && " ") + piece;
    if (whole(first)) break;
  }
  return { first, more: first.length < all.length };
}

/** The newest thing that the agent considers, in one sentence without its Markdown. */
export const latestThought = (text: string) =>
  firstSentence(text.trim().split(/\n+/).at(-1) ?? "").first.replace(
    /[*`]+/g,
    "",
  );

/** The draft was handed in, and the agent only sums up what it did. */
export function isHandedIn({ parts }: ChatTurn) {
  const last = parts.filter((p) => p.type === "tool").at(-1);
  return last?.type === "tool" && isEnd(last) && last.state !== "stopped";
}
const isEnd = (part: ChatPart) =>
  part.type === "tool" &&
  part.name === "studio_commit" &&
  part.state !== "failed";

/** The parts that tell somebody something, with thoughts in a row as one. */
export function tellingParts(parts: ChatPart[]) {
  const result: ChatPart[] = [];
  for (const part of parts) {
    // The draft below says that it is there.
    if (isEnd(part)) continue;
    const last = result.at(-1);
    if (part.type === "thought" && last?.type === "thought")
      result[result.length - 1] = {
        ...last,
        text: `${last.text}\n\n${part.text}`,
      };
    else result.push(part);
  }
  return result;
}
