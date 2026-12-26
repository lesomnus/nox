import type { ComponentPropsWithRef, CSSProperties } from "react";
import { LayoutStyle, splitItem, type LayoutItemProps } from "../layout-props";
import styles from "../layout.module.css";
import {
  themeTokens,
  tokenValue,
  type ColorValue,
  type RadiusValue,
  type Spacing,
} from "../tokens";

/** Surface props shared by every box-like primitive. */
export type SurfaceProps = {
  /** Pixels, a spacing token or a CSS padding value. */
  padding?: Spacing;
  /** Inline (left and right) padding. Overrides padding on that axis. */
  paddingX?: Spacing;
  /** Block (top and bottom) padding. Overrides padding on that axis. */
  paddingY?: Spacing;
  /** Padding on one side. Overrides padding and paddingY. */
  paddingTop?: Spacing;
  /** Padding on one side. Overrides padding and paddingX. */
  paddingRight?: Spacing;
  /** Padding on one side. Overrides padding and paddingY. */
  paddingBottom?: Spacing;
  /** Padding on one side. Overrides padding and paddingX. */
  paddingLeft?: Spacing;
  radius?: RadiusValue;
  /** A color token or any CSS background. */
  background?: ColorValue;
  /** A color token draws a 1px line. Any CSS border is also accepted. */
  border?: ColorValue;
  /** Text color inherited by the content. */
  color?: ColorValue;
  overflow?: CSSProperties["overflow"];
};

export type BoxProps = Omit<ComponentPropsWithRef<"div">, "color"> &
  LayoutItemProps &
  SurfaceProps;

export function borderValue(border: ColorValue | undefined) {
  return border !== undefined && Object.hasOwn(themeTokens.color, border)
    ? `1px solid ${tokenValue("color", border)}`
    : border;
}

/** Resolve box props to native ones after a primitive has added its own styles. */
export function boxProps(
  { className, style, ...props }: BoxProps,
  layout: LayoutStyle,
) {
  const [item, rest] = splitItem(props);
  const {
    padding,
    paddingX,
    paddingY,
    paddingTop,
    paddingRight,
    paddingBottom,
    paddingLeft,
    radius,
    background,
    border,
    color,
    overflow,
    ...native
  } = rest;
  layout
    .add(styles.box)
    .set(styles.padding, "padding", tokenValue("space", padding))
    .set(styles.paddingX, "padding-x", tokenValue("space", paddingX))
    .set(styles.paddingY, "padding-y", tokenValue("space", paddingY))
    .set(styles.paddingTop, "padding-top", tokenValue("space", paddingTop))
    .set(
      styles.paddingRight,
      "padding-right",
      tokenValue("space", paddingRight),
    )
    .set(
      styles.paddingBottom,
      "padding-bottom",
      tokenValue("space", paddingBottom),
    )
    .set(styles.paddingLeft, "padding-left", tokenValue("space", paddingLeft))
    .set(styles.radius, "radius", tokenValue("radius", radius))
    .set(styles.background, "background", tokenValue("color", background))
    .set(styles.border, "border", borderValue(border))
    .set(styles.color, "color", tokenValue("color", color))
    .set(styles.overflow, "overflow", overflow)
    .item(item);
  return {
    ...native,
    className: layout.className(className),
    style: layout.style(style),
  };
}

/** One region with bounds, padding and a surface. It is a plain div by default. */
export function Box(props: BoxProps) {
  return <div {...boxProps(props, new LayoutStyle())} />;
}
