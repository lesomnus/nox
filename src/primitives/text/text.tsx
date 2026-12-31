import { createElement } from "react";
import type { ComponentPropsWithRef } from "react";
import { LayoutStyle, splitItem, type LayoutItemProps } from "../layout-props";
import layoutStyles from "../layout.module.css";
import {
  tokenValue,
  type ColorValue,
  type FontSizeValue,
  type ThemeToken,
} from "../tokens";
import styles from "./text.module.css";

export type TextProps = Omit<ComponentPropsWithRef<"span">, "color"> &
  LayoutItemProps & {
    /** The HTML element. It sets the meaning and never the appearance. */
    as?:
      | "span"
      | "p"
      | "div"
      | "strong"
      | "em"
      | "small"
      | "code"
      | "h1"
      | "h2"
      | "h3"
      | "h4"
      | "h5"
      | "h6";
    /** The appearance. Choose the element for headings separately with as. */
    variant?:
      | "body"
      | "title"
      | "heading"
      | "subheading"
      | "muted"
      | "caption"
      | "mono";
    color?: ColorValue;
    size?: FontSizeValue;
    weight?: "regular" | "medium" | "semibold" | "bold";
    font?: ThemeToken<"font">;
    align?: "start" | "center" | "end";
    /** Line breaking. nowrap keeps one line without hiding the overflow. */
    wrap?: "wrap" | "nowrap" | "balance" | "pretty";
    /**
     * Where a word may break. `"keep"` only between words, as Korean has it by default.
     * A word that is too long for its line breaks in any case.
     */
    wordBreak?: "normal" | "keep" | "all";
    /** Keep one line and end it with an ellipsis. */
    truncate?: boolean;
    /** Most lines to show before the text ends with an ellipsis. */
    lines?: number;
  };

const weights = { regular: 400, medium: 500, semibold: 600, bold: 700 };

export function Text({
  as: Tag = "span",
  variant = "body",
  color,
  size,
  weight,
  font,
  align,
  wrap,
  wordBreak,
  truncate,
  lines,
  className,
  style,
  ...props
}: TextProps) {
  const [item, native] = splitItem(props);
  const block =
    align !== undefined ||
    ["width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight"].some(
      (name) => item[name as keyof LayoutItemProps] !== undefined,
    );
  const layout = new LayoutStyle()
    // An inline box ignores sizes and alignment.
    .add(styles.text, block ? styles.block : undefined, styles[variant])
    .set(styles.size, "font-size", tokenValue("fontSize", size))
    .set(styles.weight, "font-weight", weight && weights[weight])
    .set(styles.font, "font", tokenValue("font", font))
    .set(styles.align, "text-align", align)
    .set(styles.wrap, "text-wrap", wrap)
    .add(wordBreak && styles[wordBreak])
    .add(truncate ? styles.truncate : undefined)
    .set(
      styles.lines,
      "lines",
      !truncate && lines !== undefined && lines >= 1
        ? Math.floor(lines)
        : undefined,
    )
    .set(layoutStyles.color, "color", tokenValue("color", color))
    .item(item);
  return createElement(Tag, {
    ...native,
    className: layout.className(className),
    style: layout.style(style),
  });
}
