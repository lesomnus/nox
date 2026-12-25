import { boxProps, type BoxProps } from "../box/box-component";
import { LayoutStyle, length } from "../layout-props";
import styles from "../layout.module.css";
import { tokenValue, type Spacing } from "../tokens";

export type ContainerProps = Omit<BoxProps, "maxWidth"> & {
  /** Widest the content becomes, excluding the gutters. */
  maxWidth?: number | string;
  /** Space kept on both sides. By default it follows the available width. */
  gutter?: Spacing;
};

// 4% of the parent, from the compact to the regular page gutter. A percentage
// resolves against the parent, so a narrow panel gets narrow gutters.
const fluid =
  "clamp(calc(3 * var(--ui-space, 4px)), 4%, calc(9 * var(--ui-space, 4px)))";

/** A centered column with a maximum content width and side gutters. */
export function Container({
  maxWidth = "var(--ui-section-layout-max-width)",
  gutter,
  ...props
}: ContainerProps) {
  return (
    <div
      {...boxProps(
        props,
        new LayoutStyle()
          .add(styles.container)
          .variable("content-max", length(maxWidth)!)
          .variable("gutter", tokenValue("space", gutter) ?? fluid),
      )}
    />
  );
}
