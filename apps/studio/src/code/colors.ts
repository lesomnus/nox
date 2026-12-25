import type { CSSProperties } from "react";
import { useTheme } from "@lesomnus/nox";
import { paletteForTheme } from "@lesomnus/nox/editor";

/** The colors of source text, as variables for `code.css`. */
export function useCodeColors() {
  const { theme } = useTheme();
  const palette = paletteForTheme("muted", theme);
  return {
    "--code-comment": palette.comment,
    "--code-string": palette.string,
    "--code-number": palette.number,
    "--code-keyword": palette.keyword,
    "--code-tag": palette.title,
    "--code-attr": palette.attr,
  } as CSSProperties;
}
