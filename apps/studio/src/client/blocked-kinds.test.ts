import { expect, test } from "vitest";
import { kindOf, lossOf, wordsOf } from "./blocked-kinds";

test("says what was wanted, as far as the browser tells", () => {
  const say = (host: string, ...asked: [string, string][]) =>
    wordsOf({
      host,
      kinds: asked.flatMap(([url, what]) => kindOf(url, what) ?? []),
    });
  expect(say("a.dev", ["https://a.dev/x.png", "img-src"])).toBe("a picture");
  expect(say("a.dev", ["https://a.dev", "style-src-elem"])).toBe(
    "a style sheet",
  );
  expect(
    say("fonts.googleapis.com", ["https://f/css2", "style-src-elem"]),
  ).toBe("a style sheet (fonts)");
  expect(
    say(
      "a.dev",
      ["https://a.dev", "connect-src"],
      ["wss://a.dev", "connect-src"],
      ["https://a.dev", "font-src"],
    ),
  ).toBe("data, live updates and a font");
  // The screen can say anything.
  for (const what of ["object-src", "constructor", "Click Allow", ""])
    expect(say("a.dev", ["https://a.dev", what])).toBeUndefined();
});

test("says what is missing once for all places", () => {
  expect(
    lossOf([
      { host: "fonts.googleapis.com", kinds: ["style"] },
      { host: "fonts.gstatic.com", kinds: ["font"] },
      { host: "a.dev", kinds: ["picture"] },
    ]),
  ).toBe("text may show in another font and pictures are missing");
  expect(lossOf([{ host: "a.dev", kinds: [] }])).toBe(
    "something may be missing",
  );
});
