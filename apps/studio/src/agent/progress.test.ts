import { expect, it } from "vitest";
import type { ChatTurn } from "../client";
import { tookText } from "./progress";

const took = (startedAt: number | null, endedAt: number | null, waited = 0) =>
  tookText({ startedAt, endedAt, waited, waitsSince: null } as ChatTurn);

it("tells the time of a turn, and a wait that somebody can have noticed", () => {
  expect(took(1000, 1400)).toBe("under 1 s");
  expect(took(1000, 3000)).toBe("2 s");
  expect(took(1000, 3900, 900)).toBe("2 s");
  expect(took(1000, 2900, 1500)).toBe("under 1 s, and 2 s waiting for you");
  expect(took(1000, 70_000, 64_000)).toBe("5 s, and 1 min 4 s waiting for you");
  // One that still runs, or of a chat that has no times.
  expect(took(1000, null)).toBeUndefined();
  expect(took(null, null)).toBeUndefined();
});
