import type { ComponentPropsWithRef } from "react";
import { LayoutStyle } from "../layout-props";
import styles from "../layout.module.css";
import { tokenValue, type ColorValue } from "../tokens";

export type DividerProps = Omit<
  ComponentPropsWithRef<"div">,
  "children" | "color"
> & {
  /** Use inside a row. The line stretches across the row's height. */
  vertical?: boolean;
  /** Hide a purely visual line from assistive technology. */
  decorative?: boolean;
  color?: ColorValue;
};

/** A line between related content. It is a semantic separator unless decorative. */
export function Divider({
  vertical = false,
  decorative = false,
  color,
  className,
  style,
  ...props
}: DividerProps) {
  const layout = new LayoutStyle()
    .add(styles.divider, vertical ? styles.vertical : styles.horizontal)
    .set(styles.background, "background", tokenValue("color", color));
  return (
    <div
      role={decorative ? "presentation" : "separator"}
      aria-orientation={
        decorative ? undefined : vertical ? "vertical" : "horizontal"
      }
      {...props}
      className={layout.className(className)}
      style={layout.style(style)}
    />
  );
}
