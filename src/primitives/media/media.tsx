import type { ComponentPropsWithRef, CSSProperties } from "react";
import { Box, type BoxProps } from "../box/box";

export function AspectRatio({
  ratio,
  style,
  ...props
}: BoxProps & { ratio: NonNullable<CSSProperties["aspectRatio"]> }) {
  return <Box {...props} style={{ aspectRatio: ratio, ...style }} />;
}

export type ImageProps = ComponentPropsWithRef<"img"> & {
  alt: string;
  fit?: CSSProperties["objectFit"];
  position?: CSSProperties["objectPosition"];
  ratio?: CSSProperties["aspectRatio"];
};
export function Image({
  fit = "cover",
  position = "center",
  ratio,
  style,
  ...props
}: ImageProps) {
  return (
    <img
      {...props}
      style={{
        display: "block",
        maxWidth: "100%",
        objectFit: fit,
        objectPosition: position,
        aspectRatio: ratio,
        ...style,
      }}
    />
  );
}
