import { expect, it } from "vitest";
import { reduceChat, type ChatEvent, type ChatTurn } from "../client";
import looksOff from "../../fixtures/chats/looks-off.json";
import {
  firstSentence,
  isHandedIn,
  latestThought,
  tellingParts,
} from "./prose";

it("finds the first sentence of an answer", () => {
  const first = (text: string) => firstSentence(text);
  expect(first("The gap is 24px now. It was 16px.")).toEqual({
    first: "The gap is 24px now.",
    more: true,
  });
  expect(first("One sentence.")).toEqual({
    first: "One sentence.",
    more: false,
  });
  expect(first("Use a unit, e.g. px, in `Card.save`. Then go on.").first).toBe(
    "Use a unit, e.g. px, in `Card.save`.",
  );
  // Bold text over two sentences stays bold.
  expect(first("**All done. Really.** Bye.").first).toBe(
    "**All done. Really.**",
  );
  expect(first("It is ready:\n\n- **Title:** larger").first).toBe(
    "It is ready:",
  );
  expect(first("Two columns:\n| a | b |\n| - | - |").first).toBe(
    "Two columns:",
  );
  expect(first("간격을 넓혔어요. 확인해 주세요.").first).toBe(
    "간격을 넓혔어요.",
  );
  expect(first("")).toEqual({ first: "", more: false });
});

it("tells the newest thought", () => {
  expect(
    latestThought(
      "I looked at it.\n\nNow the `gap` is **wide**. It has to be 8",
    ),
  ).toBe("Now the gap is wide.");
  expect(latestThought("")).toBe("");
});

it("leaves out the end of the task and joins thoughts", () => {
  const turn = (events: unknown[]) =>
    (events as ChatEvent[]).reduce(reduceChat, [] as ChatTurn[])[0];
  const { events } = looksOff;
  const done = turn(events);
  expect(
    done.parts.some((p) => p.type === "tool" && p.name === "studio_commit"),
  ).toBe(true);
  const shown = tellingParts(done.parts);
  expect(
    shown.some((p) => p.type === "tool" && p.name === "studio_commit"),
  ).toBe(false);
  const end = events.findIndex((e) => e.name === "studio_commit");
  expect(isHandedIn(turn(events.slice(0, end)))).toBe(false);
  expect(isHandedIn(turn(events.slice(0, end + 2)))).toBe(true);

  const thought = (text: string) => ({ type: "thought" as const, text });
  const commit = {
    type: "tool" as const,
    call: "a",
    name: "studio_commit",
    title: "Finished the task",
    state: "done" as const,
  };
  expect(tellingParts([thought("One."), commit, thought("Two.")])).toEqual([
    thought("One.\n\nTwo."),
  ]);
  // It is not the end then.
  const failed = { ...commit, state: "failed" as const };
  expect(tellingParts([failed])).toEqual([failed]);
});
