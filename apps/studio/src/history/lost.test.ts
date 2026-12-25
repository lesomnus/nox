import { expect, it } from "vitest";
import type { History, HistoryEntry } from "../client";
import { dropped } from "./lost";

const entry = (id: string, ...documents: string[]) =>
  ({
    id,
    documents: documents.map((document) => ({ document })),
  }) as HistoryEntry;
const history = (...entries: HistoryEntry[]): History => ({
  entries,
  undo: null,
  redo: null,
});

it("finds the entries that a save outside Studio ended", () => {
  const [a, b, c] = [entry("1", "x"), entry("2", "x", "y"), entry("3", "y")];
  const outside = new Set(["x"]);
  expect(dropped(history(a, b, c), history(c), outside)).toEqual([a, b]);
  expect(dropped(history(a, b, c), history(a, b, c), outside)).toEqual([]);
  // The oldest entry goes away by itself once the history is full.
  expect(dropped(history(c), history(), outside)).toEqual([]);
});
