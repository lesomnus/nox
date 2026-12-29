import { expect, it } from "vitest";
import { titles, type Finding, type FindingKind } from "../state/tidy";
import { asksToTidy, openPrompt, tidyPrompt } from "./tidy";

it("knows its own words, also when somebody types them", () => {
  for (const count of [0, 1, 2])
    for (const rest of [false, true])
      expect(asksToTidy(tidyPrompt(count, rest))).toEqual({
        ...{ rest, all: !count },
      });
  expect(asksToTidy(" tidy up this screen. ")).toEqual({
    ...{ rest: false, all: true },
  });
  expect(asksToTidy("Tidy this and add a button")).toBeUndefined();
  expect(asksToTidy("Make this tidy")).toBeUndefined();
});

it("knows what a request about one kind or one finding is about", () => {
  const property = "style/padding, gap";
  for (const kind of Object.keys(titles) as FindingKind[]) {
    expect(asksToTidy(openPrompt(0, kind))).toEqual({
      ...{ rest: false, all: true, kind },
    });
    expect(asksToTidy(openPrompt(1, kind, { property } as Finding))).toEqual({
      ...{ rest: false, all: false, kind, property: "padding, gap" },
    });
  }
  expect(asksToTidy("Tidy this: the header")).toBeUndefined();
});
