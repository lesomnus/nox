import type { CSSProperties } from "react";
import { useTheme } from "@lesomnus/nox";
import { paletteForTheme } from "@lesomnus/nox/editor";

/** Lines that are selected or changed have a background of their own, so the text is stronger. */
const strong = (color: string) =>
  `color-mix(in srgb, ${color} 80%, var(--ui-shade-255))`;
/** The colors of source text, as variables for `code.css`. */
export function codeColors(theme: "light" | "dark") {
  const palette = paletteForTheme("muted", theme);
  return {
    "--code-comment": strong(palette.comment),
    "--code-string": strong(palette.string),
    "--code-number": strong(palette.number),
    "--code-keyword": strong(palette.keyword),
    "--code-tag": strong(palette.title),
    "--code-attr": strong(palette.attr),
  } as CSSProperties;
}
export const useCodeColors = () => codeColors(useTheme().theme);
