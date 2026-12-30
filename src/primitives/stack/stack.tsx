import { boxProps, renderBox, type BoxProps } from "../box/box";
import { LayoutStyle } from "../layout-props";
import styles from "../layout.module.css";
import { tokenValue, type Spacing } from "../tokens";
import { useBelow, useMergedRef, type BelowRules } from "../use-below";

export type StackLayout = {
  direction?: "row" | "column";
  /** Space between children on both axes. */
  gap?: Spacing;
  /** Space between wrapped lines, or between the children of a column. */
  rowGap?: Spacing;
  /** Space between children on the same line. */
  columnGap?: Spacing;
  /** Cross-axis alignment. A child can override it with alignSelf. */
  align?: "start" | "center" | "end" | "stretch" | "baseline";
  /** Main-axis distribution. */
  justify?:
    | "start"
    | "center"
    | "end"
    | "space-between"
    | "space-around"
    | "space-evenly";
  wrap?: boolean;
};

export type StackProps = BoxProps &
  StackLayout & {
    /** Overrides while the stack's own content width is below a breakpoint. */
    below?: BelowRules<StackLayout>;
  };

/** Children in a row or a column. */
export function Stack({ below, ref, ...props }: StackProps) {
  const [element, attach] = useMergedRef(ref);
  const {
    direction = "column",
    gap,
    rowGap,
    columnGap,
    align,
    justify,
    wrap,
    ...box
  } = { ...props, ...useBelow(below, element) };
  const layout = new LayoutStyle()
    .add(styles.stack, direction === "row" ? styles.row : styles.column)
    .add(wrap ? styles.wrap : undefined)
    .set(styles.gap, "gap", tokenValue("space", gap))
    .set(styles.rowGap, "row-gap", tokenValue("space", rowGap))
    .set(styles.columnGap, "column-gap", tokenValue("space", columnGap))
    .set(styles.align, "align", align)
    .set(styles.justify, "justify", justify);
  return renderBox({ ...boxProps(box, layout), ref: attach });
}
