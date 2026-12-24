import { Box, space, type BoxProps, type Spacing } from "../box/box";

export type StackProps = BoxProps & {
  direction?: "row" | "column";
  gap?: Spacing;
  align?: "start" | "center" | "end" | "stretch" | "baseline";
  justify?:
    | "start"
    | "center"
    | "end"
    | "space-between"
    | "space-around"
    | "space-evenly";
  wrap?: boolean;
};

export function Stack({
  direction = "column",
  gap = 0,
  align = "stretch",
  justify = "start",
  wrap = false,
  style,
  ...props
}: StackProps) {
  return (
    <Box
      {...props}
      style={{
        display: "flex",
        flexDirection: direction,
        gap: space(gap),
        alignItems: align,
        justifyContent: justify,
        flexWrap: wrap ? "wrap" : "nowrap",
        ...style,
      }}
    />
  );
}
