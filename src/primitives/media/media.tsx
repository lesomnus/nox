import {
  useLayoutEffect,
  useState,
  type ComponentPropsWithRef,
  type CSSProperties,
} from "react";
import { boxProps, type BoxProps } from "../box/box-component";
import { LayoutStyle, splitItem, type LayoutItemProps } from "../layout-props";
import styles from "../layout.module.css";
import { tokenValue, type ColorValue, type RadiusValue } from "../tokens";
import { useMergedRef } from "../use-below";

export type AspectRatioProps = BoxProps & {
  ratio: NonNullable<CSSProperties["aspectRatio"]>;
};

/** Reserves an area with a fixed shape before its content is available. */
export function AspectRatio({ ratio, ...props }: AspectRatioProps) {
  return (
    <div
      {...boxProps(props, new LayoutStyle().set(styles.ratio, "ratio", ratio))}
    />
  );
}

export type ImageProps = Omit<
  ComponentPropsWithRef<"img">,
  "width" | "height"
> &
  LayoutItemProps & {
    /** Describe the image, or pass an empty string when it is decorative. */
    alt: string;
    fit?: CSSProperties["objectFit"];
    /** The part to keep visible when the image is cropped, such as "50% 20%". */
    position?: CSSProperties["objectPosition"];
    ratio?: CSSProperties["aspectRatio"];
    radius?: RadiusValue;
    /** Surface shown until the image has loaded. Reserve its size with ratio. */
    placeholder?: ColorValue;
  };

export function Image({
  fit = "cover",
  position = "center",
  ratio,
  radius,
  placeholder,
  className,
  style,
  ref,
  onLoad,
  onError,
  ...props
}: ImageProps) {
  const [element, attach] = useMergedRef(ref);
  const { src, srcSet } = props;
  const source = `${src ?? ""} ${srcSet ?? ""}`;
  const [settled, setSettled] = useState<string>();
  useLayoutEffect(() => {
    // A cached or server-rendered image can finish before React attaches.
    if (placeholder && element.current?.complete) setSettled(source);
  }, [placeholder, source, element]);
  const [{ width, height, ...item }, native] = splitItem(props);
  const layout = new LayoutStyle()
    .add(styles.image)
    .variable("fit", fit)
    .variable("position", position)
    .set(styles.ratio, "ratio", ratio)
    .set(styles.radius, "radius", tokenValue("radius", radius))
    .item(item);
  // Numbers and lengths stay native attributes, which reserve the image's area.
  const attributes: { width?: number | string; height?: number | string } = {};
  if (width === "fill" || width === "hug") layout.size("width", width);
  else attributes.width = width;
  if (height === "fill" || height === "hug") layout.size("height", height);
  else attributes.height = height;
  const loading = placeholder !== undefined && settled !== source;
  if (loading)
    layout.set(styles.loading, "placeholder", tokenValue("color", placeholder));
  return (
    <img
      {...native}
      {...attributes}
      ref={attach}
      data-loading={loading || undefined}
      className={layout.className(className)}
      style={layout.style(style)}
      onLoad={(event) => {
        setSettled(source);
        onLoad?.(event);
      }}
      onError={(event) => {
        setSettled(source);
        onError?.(event);
      }}
    />
  );
}
