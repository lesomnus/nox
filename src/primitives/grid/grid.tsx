import { boxProps, renderBox, type BoxProps } from "../box/box";
import { LayoutStyle } from "../layout-props";
import styles from "../layout.module.css";
import { tokenValue, type Spacing } from "../tokens";
import { useBelow, useMergedRef, type BelowRules } from "../use-below";

/**
 * A count makes equal tracks. In a list, numbers are pixels and `fr` tracks can
 * shrink below their content. A string is a CSS track list.
 */
export type GridTracks = number | string | readonly (number | string)[];

export type GridLayout = {
  columns?: GridTracks;
  rows?: GridTracks;
  gap?: Spacing;
  rowGap?: Spacing;
  columnGap?: Spacing;
  /** Block alignment of items inside their cells. */
  align?: "start" | "center" | "end" | "stretch" | "baseline";
  /** Inline alignment of items inside their cells. */
  justify?: "start" | "center" | "end" | "stretch";
};

export type GridProps = BoxProps &
  GridLayout & {
    /** Overrides while the grid's own content width is below a breakpoint. */
    below?: BelowRules<GridLayout>;
  };

const count = (tracks: number) => Math.max(1, Math.floor(tracks) || 1);

function template(tracks: GridTracks | undefined, flexible: string) {
  if (tracks === undefined) return undefined;
  if (typeof tracks === "number")
    return `repeat(${count(tracks)}, ${flexible})`;
  if (typeof tracks === "string") return tracks;
  return tracks
    .map((track) =>
      typeof track === "number"
        ? `${track}px`
        : /^\d*\.?\d+fr$/.test(track)
          ? `minmax(0, ${track})`
          : track,
    )
    .join(" ");
}

/** Children in columns and rows. */
export function Grid({ below, ref, ...props }: GridProps) {
  const [element, attach] = useMergedRef(ref);
  const active = useBelow(below, element);
  const {
    columns = 1,
    rows,
    gap,
    rowGap,
    columnGap,
    align,
    justify,
    ...box
  } = { ...props, ...active };
  const columnCount =
    typeof columns === "number"
      ? count(columns)
      : typeof columns === "string"
        ? undefined
        : columns.length;
  const layout = new LayoutStyle()
    .add(
      styles.grid,
      active.columns !== undefined && columnCount === 1
        ? styles.collapsed
        : undefined,
    )
    .set(styles.columns, "columns", template(columns, "minmax(0, 1fr)"))
    .set(styles.rows, "rows", template(rows, "auto"))
    // The count is inherited by GridItem. A CSS track list has no known count,
    // so clear the one a surrounding grid may have published.
    .variable("column-count", columnCount ?? "initial")
    .set(styles.gap, "gap", tokenValue("space", gap))
    .set(styles.rowGap, "row-gap", tokenValue("space", rowGap))
    .set(styles.columnGap, "column-gap", tokenValue("space", columnGap))
    .set(styles.align, "align", align)
    .set(styles.justifyItems, "justify-items", justify);
  return renderBox({ ...boxProps(box, layout), ref: attach });
}

export type GridItemProps = BoxProps & {
  /** Columns to cover, limited to the columns a responsive Grid has. */
  span?: number;
  rowSpan?: number;
  /** First column line, counted from 1. Omit it for automatic placement. */
  column?: number;
  /** First row line, counted from 1. Omit it for automatic placement. */
  row?: number;
};

/** A cell with an explicit span or position. Other children need no wrapper. */
export function GridItem({
  span = 1,
  rowSpan = 1,
  column,
  row,
  ...props
}: GridItemProps) {
  const layout = new LayoutStyle()
    .add(styles.gridItem)
    .set(styles.columnSpan, "span", span === 1 ? undefined : span)
    .set(styles.rowSpan, "row-span", rowSpan === 1 ? undefined : rowSpan)
    .set(styles.columnStart, "column-start", column)
    .set(styles.rowStart, "row-start", row);
  return renderBox(boxProps(props, layout));
}
