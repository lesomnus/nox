import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { themeTokens } from "../../src/primitives/tokens";
import { sizes } from "./sizes";

const css = readFileSync(
  new URL("../../src/theme/tokens.css", import.meta.url),
  "utf8",
);
const variables = new Map(
  [...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [
    name,
    value.trim(),
  ]),
);
/** The pixels of a length of these tokens: a variable, a multiple, or a number with its unit. */
function pixels(value: string): number {
  const variable = /^var\((--[\w-]+)(?:,.*)?\)$/.exec(value);
  if (variable) return pixels(variables.get(variable[1])!);
  const product = /^calc\((.+) \* (.+)\)$/.exec(value);
  if (product) return pixels(product[1]) * pixels(product[2]);
  const [, number, unit] = /^([\d.]+)(px|rem|)$/.exec(value)!;
  return Number(number) * (unit === "rem" ? 16 : 1);
}

it.each(["space", "radius", "fontSize"] as const)(
  "has the pixels of each %s token",
  (kind) => {
    const real = Object.entries(themeTokens[kind]).map(([name, value]) => [
      name,
      pixels(value),
    ]);
    expect(sizes[kind]).toEqual(Object.fromEntries(real));
  },
);
