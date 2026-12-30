import { useEffect, useRef, useState } from "react";
import { workedUntil, type ChatTurn, type Places } from "../client";
import { current } from "../state/store";
import { isHandedIn, latestThought } from "./prose";
import { earlierPrompts } from "./state";

/** The end of a text that is still being written, as one line without its Markdown. */
export const lastLine = (text: string) =>
  (text.trim().split(/\n+/).at(-1) ?? "").replace(
    /[*_`#>]+|^\s*[-\d.]+\s/g,
    "",
  );

/** The question that the agent waits with, if it asked for more permissions. */
export function openRequest({ parts }: ChatTurn) {
  const last = parts.filter((p) => p.type === "tool" && p.asks).at(-1);
  return last?.type === "tool" && last.state === "running" ? last : undefined;
}
/** What the agent does now, in one line. */
export function statusOf(turn: ChatTurn) {
  const { status, thought, parts } = turn;
  if (status === "stopping") return "Stopping…";
  const asking = openRequest(turn);
  if (asking) return `Waiting for you to allow ${asking.asks}`;
  if (turn.waitsSince !== null) return "Waiting for you to allow more";
  const last = parts.at(-1);
  if (last?.type === "text" && !thought.trim()) return lastLine(last.text);
  if (isHandedIn(turn)) return "The draft is ready";
  if (last?.type === "tool" && last.state === "running")
    return last.groups?.at(-1)?.text ?? last.steps?.at(-1) ?? last.title;
  if (thought.trim()) return latestThought(thought);
  return status === "waiting" ? "Starting…" : "Thinking…";
}

/** The layers of the newest edit, which the agent makes now or made last. */
export function placesNow({ parts }: ChatTurn): Places | undefined {
  const edits = parts.filter((p) => p.type === "tool" && p.places);
  const last = edits.at(-1);
  return last?.type === "tool" ? last.places : undefined;
}
/** What layers of another version are called now, without those that are gone. */
export const idsNow = (
  ids: readonly (string | null)[],
  revision: string,
): string[] => [
  ...new Set(ids.flatMap((id) => (id && current(id, revision)) || [])),
];

export function timeText(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return seconds < 60
    ? `${seconds} s`
    : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}
/**
 * How long a turn took, with the waits for the person apart. One that nobody noticed is not named.
 */
export function tookText(turn: ChatTurn) {
  const { endedAt, waited } = turn;
  const worked = endedAt === null ? null : workedUntil(turn, endedAt);
  if (worked === null) return;
  const text = worked < 1000 ? "under 1 s" : timeText(worked);
  return waited < 1000
    ? text
    : `${text}, and ${timeText(waited)} waiting for you`;
}
/** How long the agent is at work, or waits for the person if it does. */
export function TurnClock({ turn }: { turn: ChatTurn }) {
  const { startedAt, waited, waitsSince } = turn;
  return (
    <Elapsed
      since={waitsSince ?? (startedAt === null ? null : startedAt + waited)}
    />
  );
}
/** The time since a moment. Nothing reads it out, since it changes all the time. */
export function Elapsed({ since }: { since: number | null | undefined }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (!since) return null;
  return (
    <span className="elapsed" aria-hidden="true">
      {timeText(now - since)}
    </span>
  );
}

/** ↑ in an empty field brings back earlier requests, one after the other, and ↓ leads back. */
export function useRecall(text: string, setText: (text: string) => void) {
  const at = useRef(-1);
  return (key: string) => {
    const list = earlierPrompts();
    // Somebody who changed the text moves the cursor in it.
    const shown = at.current >= 0 && list[at.current] === text;
    if (!shown) at.current = -1;
    if (text && !shown) return false;
    const step = { ArrowUp: 1, ArrowDown: -1 }[key];
    if (!step) return false;
    const next = at.current + step;
    if (next < -1 || next >= list.length) return shown;
    at.current = next;
    setText(list[next] ?? "");
    return true;
  };
}
