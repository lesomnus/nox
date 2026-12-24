import { Box, type BoxProps } from "../box/box";

export function Layer({ style, ...props }: BoxProps) {
  return (
    <Box
      {...props}
      style={{ position: "relative", isolation: "isolate", ...style }}
    />
  );
}

export type LayerItemProps = BoxProps & {
  anchor?: "top-left" | "top-right" | "bottom-left" | "bottom-right" | "center";
  x?: number;
  y?: number;
};
/** Offsets are measured inward from the selected edges, or right/down from center. */
export function LayerItem({
  anchor = "top-left",
  x = 0,
  y = 0,
  style,
  ...props
}: LayerItemProps) {
  const position =
    anchor === "center"
      ? {
          top: `calc(50% + ${y}px)`,
          left: `calc(50% + ${x}px)`,
          transform: "translate(-50%, -50%)",
        }
      : {
          [anchor.startsWith("top") ? "top" : "bottom"]: y,
          [anchor.endsWith("left") ? "left" : "right"]: x,
        };
  return (
    <Box {...props} style={{ position: "absolute", ...position, ...style }} />
  );
}
