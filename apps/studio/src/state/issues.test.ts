import { expect, it } from "vitest";
import { different } from "./issues";

it("names what several windows ran into once", () => {
  const problem = (message: string, line?: number) => ({
    stage: "render" as const,
    message,
    line,
  });
  const all = [problem("No.", 2), problem("No.", 2), problem("No.", 3)];
  expect(different(all)).toEqual([problem("No.", 2), problem("No.", 3)]);
  // The same list, or every look at the state would render again.
  expect(different(all)).toBe(different(all));
});
it("leaves out that a screen throws in another window", () => {
  const thrown = { stage: "render" as const, message: "No." };
  const broken = { stage: "transform" as const, message: "No module." };
  expect(
    different([
      { ...thrown, elsewhere: true },
      { ...broken, elsewhere: true },
    ]),
  ).toEqual([{ ...broken, elsewhere: true }]);
});
