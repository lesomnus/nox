import type { ComponentPropsWithRef, CSSProperties } from "react";

export const spacing = { xs: 1, sm: 2, md: 3, lg: 4, xl: 6 } as const;
export type Spacing = number | keyof typeof spacing;

export function space(value?: Spacing) {
  return typeof value === "string"
    ? `calc(var(--ui-space, 4px) * ${spacing[value]})`
    : value;
}

export type BoxProps = ComponentPropsWithRef<"div"> &
  Pick<
    CSSProperties,
    | "width"
    | "height"
    | "minWidth"
    | "minHeight"
    | "maxWidth"
    | "maxHeight"
    | "overflow"
    | "background"
    | "border"
  > & {
    padding?: Spacing;
    radius?: CSSProperties["borderRadius"];
  };

export function Box({
  width,
  height,
  minWidth,
  minHeight,
  maxWidth,
  maxHeight,
  overflow,
  background,
  border,
  padding,
  radius,
  style,
  ...props
}: BoxProps) {
  return (
    <div
      {...props}
      style={{
        boxSizing: "border-box",
        width,
        height,
        minWidth,
        minHeight,
        maxWidth,
        maxHeight,
        overflow,
        background,
        border,
        padding: space(padding),
        borderRadius: radius,
        ...style,
      }}
    />
  );
}
