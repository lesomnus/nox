import { expect, it } from "vitest";
import { asksToTidy, tidyPrompt } from "./tidy";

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
