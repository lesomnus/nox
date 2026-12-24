import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
} from "react";
import { Box, space, type BoxProps, type Spacing } from "../box/box";

export type GridProps = BoxProps & {
  columns?: number | string;
  gap?: Spacing;
  below?: { width: number; columns: number | string };
};

export function Grid({
  below,
  columns = 1,
  gap,
  style,
  ref,
  ...props
}: GridProps) {
  const element = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number>();
  const responsive = !!below;
  useLayoutEffect(() => {
    if (!responsive || !element.current) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [responsive]);
  const narrow = below && width !== undefined && width < below.width;
  const tracks = narrow ? below.columns : columns;
  return (
    <Box
      {...props}
      ref={(node) => {
        element.current = node;
        if (typeof ref === "function") return ref(node);
        if (ref) ref.current = node;
      }}
      style={{
        display: "grid",
        gridTemplateColumns:
          typeof tracks === "number"
            ? `repeat(${Math.max(1, Math.floor(tracks))}, minmax(0, 1fr))`
            : tracks,
        gap: space(gap),
        ...style,
      }}
    />
  );
}

export function GridItem({
  span = 1,
  rowSpan = 1,
  style,
  ...props
}: ComponentPropsWithRef<"div"> & { span?: number; rowSpan?: number }) {
  return (
    <div
      {...props}
      style={{
        minWidth: 0,
        gridColumn: `span ${span}`,
        gridRow: `span ${rowSpan}`,
        ...style,
      }}
    />
  );
}
