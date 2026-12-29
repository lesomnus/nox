import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { codeColors } from "./code/colors";

type Rgb = [number, number, number];
const studio = import.meta.dirname;
const read = (path: string) =>
  readFileSync(join(studio, path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The custom properties of the page in one theme, as they are written. */
function variables(theme: "light" | "dark") {
  const all = new Map<string, string>();
  for (const file of ["../../../src/theme/tokens.css", "studio.css"])
    for (const [, selector, body] of read(file).matchAll(
      /([^{}]+)\{([^{}]*)\}/g,
    ))
      if (
        selector.includes(":root") &&
        (theme === "light" || !selector.includes('"light"'))
      )
        for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g))
          all.set(name, value.trim());
  return all;
}
/** As much of the colors of CSS as the theme uses. */
function resolve(color: string, all: Map<string, string>): Rgb {
  const text = color.trim();
  const name = /^var\((--[\w-]+)\)$/.exec(text)?.[1];
  if (name) return resolve(all.get(name) ?? `no ${name}`, all);
  if (text === "white") return [255, 255, 255];
  if (text === "black") return [0, 0, 0];
  const hex = /^#([0-9a-f]{6})$/i.exec(text)?.[1];
  if (hex)
    return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
  const mix = /^color-mix\(\s*in srgb,\s*(.+?) (\d+)%,\s*(.+?)\s*\)$/.exec(
    text,
  );
  if (!mix) throw new Error(`Not a color: ${text}`);
  const [a, b] = [resolve(mix[1], all), resolve(mix[3], all)];
  const part = Number(mix[2]) / 100;
  return a.map((v, i) => v * part + b[i] * (1 - part)) as Rgb;
}
const light = (color: Rgb) => {
  const [r, g, b] = color.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
function contrast(a: Rgb, b: Rgb) {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** What text stands on: panels, code, the canvas, fields, and any of them under the pointer. */
const SURFACES = [
  "--studio-panel",
  "--studio-frame",
  "--studio-canvas",
  "--ui-form-control-background",
  "--ui-hover",
];
/** Placeholders and everything that is said in small print are `--ui-muted`. */
const TEXTS = [
  "--ui-shade-237",
  "--ui-shade-204",
  "--ui-muted",
  "--studio-accent-text",
  "--studio-agent-text",
  "--studio-added-text",
  "--studio-removed-text",
  "--studio-warning-text",
];
const ENOUGH = 4.5;

describe.each(["light", "dark"] as const)("in the %s theme", (theme) => {
  const all = variables(theme);
  const of = (text: string, back: string) =>
    contrast(resolve(text, all), resolve(back, all));
  it.each(TEXTS)("%s can be read on every surface", (text) => {
    for (const surface of SURFACES)
      expect(of(`var(${text})`, `var(${surface})`), surface).toBeGreaterThan(
        ENOUGH,
      );
  });
  it("so can code, also in a line that is selected, shown or changed", () => {
    const tints = [
      ["--studio-accent", 14],
      ["--studio-accent", 22],
      ["--ui-action-error-color", 16],
      ["--studio-added", 16],
      ["--studio-removed", 16],
    ].map(
      ([name, part]) =>
        `color-mix(in srgb, var(${name}) ${part}%, var(--studio-frame))`,
    );
    for (const [name, color] of Object.entries(codeColors(theme)))
      for (const back of ["var(--studio-frame)", ...tints])
        expect(of(color, back), `${name} on ${back}`).toBeGreaterThan(ENOUGH);
  });
  it("and white on what is filled", () => {
    for (const fill of ["accent", "spacing", "measure"])
      expect(
        of("var(--studio-on-accent)", `var(--studio-${fill}-strong)`),
        fill,
      ).toBeGreaterThan(ENOUGH);
  });
});

it("no text of Studio takes a gray or a color that is too weak for it", () => {
  const weak =
    /[\s;{]color:\s*var\(--(ui-shade-(1[0-4]\d|[4-9]\d)|ui-text-separator)\)/;
  const css = readdirSync(studio, { recursive: true, encoding: "utf8" }).filter(
    (path) => path.endsWith(".css"),
  );
  expect(css.length).toBeGreaterThan(5);
  expect(css.filter((path) => weak.test(read(path)))).toEqual([]);
});
