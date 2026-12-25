import { expect, it } from "vitest";
import type { Snapshot } from "../frame/protocol";
import { heightFor, newHeight, VIEWPORT, type Height } from "./mirror";

/** Measures a page again after every change of its frame, until nothing changes. */
function settle(
  page: (viewport: number) => number,
  { covered = false, from = newHeight, now = 0 } = {},
) {
  let height: Height = from;
  for (let i = 0; i < 20; i++) {
    const { viewport } = height;
    const seen = { content: page(viewport), viewport, covered } as Snapshot;
    const next = heightFor(height, seen, now);
    if (next.viewport === viewport && next.shown === height.shown) return next;
    height = next;
  }
  throw new Error("The height does not settle.");
}

it("shows a short page at its own height in a whole viewport", () => {
  expect(settle(() => 152.5)).toMatchObject({ viewport: VIEWPORT, shown: 153 });
  expect(settle(() => 10).shown).toBe(80);
});

it("shows the whole viewport while something is fixed to it", () => {
  expect(settle(() => 152, { covered: true }).shown).toBe(VIEWPORT);
});

it("grows with a long page and shrinks with it", () => {
  const long = settle(() => 2300);
  expect(long).toMatchObject({ viewport: 2300, shown: 2300 });
  expect(settle(() => 1200, { from: long }).shown).toBe(1200);
  expect(settle(() => 300, { from: long })).toMatchObject({
    viewport: VIEWPORT,
    shown: 300,
  });
});

it("scrolls a page that is always taller than its viewport", () => {
  const page = (viewport: number) => viewport + 20;
  const capped = settle(page);
  expect(capped).toMatchObject({ viewport: VIEWPORT, shown: VIEWPORT });
  // Not measured over and over, but an edit can remove the reason.
  expect(settle(page, { from: capped, now: 100 }).viewport).toBe(VIEWPORT);
  expect(settle(() => 900, { from: capped, now: 60_000 }).shown).toBe(900);
});

it("ignores what was measured before the frame had its height", () => {
  const seen = { content: 500, viewport: 1000, covered: false } as Snapshot;
  expect(heightFor(newHeight, seen, 0)).toBe(newHeight);
});
