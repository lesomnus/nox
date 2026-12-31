import {
  useLayoutEffect,
  type ComponentPropsWithRef,
  type CSSProperties,
} from "react";
import { useMergedRef } from "../../primitives/use-below";
import { statColumns } from "./stat-columns";
import styles from "./stat-group.module.css";

export type StatGroupProps = ComponentPropsWithRef<"div"> & {
  /** The least width of one, in CSS pixels. */
  minWidth?: number;
};

/** Figures next to each other, in lines of the same number of them if that is possible, and without a hole. */
export function StatGroup({
  minWidth = 140,
  className = "",
  style,
  ref,
  ...props
}: StatGroupProps) {
  const [group, attach] = useMergedRef(ref);
  useLayoutEffect(() => {
    const node = group.current;
    if (!node) return;
    let last = 0;
    const arrange = () => {
      const width = node.clientWidth;
      if (!width) return;
      const gap = parseFloat(getComputedStyle(node).columnGap) || 0;
      const room = Math.max(1, Math.floor((width + gap) / (minWidth + gap)));
      const columns = statColumns(node.childElementCount, room);
      if (columns === last) return;
      last = columns;
      node.style.setProperty("--nox-stat-columns", String(columns));
    };
    arrange();
    if (typeof ResizeObserver === "undefined") return;
    const size = new ResizeObserver(arrange);
    size.observe(node);
    const list = new MutationObserver(arrange);
    list.observe(node, { childList: true });
    return () => {
      size.disconnect();
      list.disconnect();
    };
  }, [group, minWidth]);
  return (
    <div
      {...props}
      ref={attach}
      className={`${styles.group} ${className}`}
      style={
        {
          "--nox-stat-min": `min(100%, ${minWidth}px)`,
          ...style,
        } as CSSProperties
      }
    />
  );
}
