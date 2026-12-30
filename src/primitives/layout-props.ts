import type { CSSProperties } from "react";
import styles from "./layout.module.css";
import { tokenValue, type Spacing } from "./tokens";

/**
 * How large an element is on one axis. `fill` takes the space the parent has
 * left, `hug` follows the content and a number is a fixed size in CSS pixels.
 */
export type Size = "fill" | "hug" | number | (string & {});
export type SelfAlignment = "start" | "center" | "end" | "stretch" | "baseline";

/** Sizing and placement of one child inside its parent. */
export type LayoutItemProps = {
  width?: Size;
  height?: Size;
  minWidth?: CSSProperties["minWidth"];
  maxWidth?: CSSProperties["maxWidth"];
  minHeight?: CSSProperties["minHeight"];
  maxHeight?: CSSProperties["maxHeight"];
  /** Share of the free main-axis space. Siblings with 1 and 2 split it 1:2. */
  grow?: number;
  /** How readily the item gives up main-axis space. 0 keeps its size. */
  shrink?: number;
  /** Main-axis size before free space is distributed. */
  basis?: Spacing;
  /** Overrides the parent's cross-axis alignment for this child only. */
  alignSelf?: SelfAlignment;
  /** Overrides a Grid's inline alignment for this child only. */
  justifySelf?: Exclude<SelfAlignment, "baseline">;
};

/** Collects classes and the custom properties they read. */
export class LayoutStyle {
  private names: string[] = [];
  private vars: Record<string, string | number> = {};

  add(...names: (string | undefined)[]) {
    for (const name of names) if (name) this.names.push(name);
    return this;
  }

  /** Apply a class and its value, or neither when the prop is unset. */
  set(name: string, variable: string, value: string | number | undefined) {
    if (value === undefined || value === null || value === "") return this;
    this.names.push(name);
    this.vars[`--nox-${variable}`] = value;
    return this;
  }

  variable(name: string, value: string | number) {
    this.vars[`--nox-${name}`] = value;
    return this;
  }

  size(axis: "width" | "height", value: Size | undefined) {
    if (value === "fill") return this.add(styles[`${axis}Fill`]);
    if (value === "hug") return this.add(styles[`${axis}Hug`]);
    if (typeof value === "number") this.add(styles[`${axis}Fixed`]);
    return this.set(styles[axis], axis, length(value));
  }

  item({
    width,
    height,
    minWidth,
    maxWidth,
    minHeight,
    maxHeight,
    grow,
    shrink,
    basis,
    alignSelf,
    justifySelf,
  }: LayoutItemProps) {
    return this.size("width", width)
      .size("height", height)
      .set(styles.minWidth, "min-width", length(minWidth))
      .set(styles.maxWidth, "max-width", length(maxWidth))
      .set(styles.minHeight, "min-height", length(minHeight))
      .set(styles.maxHeight, "max-height", length(maxHeight))
      .set(styles.grow, "grow", grow)
      .set(styles.shrink, "shrink", shrink)
      .set(styles.basis, "basis", tokenValue("space", basis))
      .set(styles.alignSelf, "align-self", alignSelf)
      .set(styles.justifySelf, "justify-self", justifySelf);
  }

  className(extra?: string) {
    return [...this.names, extra].filter(Boolean).join(" ");
  }

  style(extra?: CSSProperties) {
    const vars = this.vars as CSSProperties;
    return extra ? { ...vars, ...extra } : vars;
  }
}

export const length = (value: string | number | undefined) =>
  typeof value === "number" ? `${value}px` : value;

/** Separate the shared item props from the element's own props. */
export function splitItem<P extends LayoutItemProps>(props: P) {
  const {
    width,
    height,
    minWidth,
    maxWidth,
    minHeight,
    maxHeight,
    grow,
    shrink,
    basis,
    alignSelf,
    justifySelf,
    ...rest
  } = props;
  const item: LayoutItemProps = {
    width,
    height,
    minWidth,
    maxWidth,
    minHeight,
    maxHeight,
    grow,
    shrink,
    basis,
    alignSelf,
    justifySelf,
  };
  return [item, rest] as const;
}
