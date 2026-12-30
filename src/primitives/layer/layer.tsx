import { boxProps, renderBox, type BoxProps } from "../box/box";
import { LayoutStyle } from "../layout-props";
import styles from "../layout.module.css";

/** A positioning context sized by its ordinary children. */
export function Layer(props: BoxProps) {
  return renderBox(boxProps(props, new LayoutStyle().add(styles.layer)));
}

export type LayerAnchor =
  | "top-left"
  | "top"
  | "top-right"
  | "left"
  | "center"
  | "right"
  | "bottom-left"
  | "bottom"
  | "bottom-right";

/** It has a place of its own over the Layer, so it cannot be sticky as well. */
export type LayerItemProps = Omit<BoxProps, "sticky" | "stickyOffset"> & {
  anchor?: LayerAnchor;
  x?: number;
  y?: number;
};

/**
 * Content over a Layer. Offsets are measured inward from the anchored edges, or
 * right and down on an axis that is centered. Negative values hang outside.
 */
export function LayerItem({
  anchor = "top-left",
  x = 0,
  y = 0,
  ...props
}: LayerItemProps) {
  const sides = anchor.split("-");
  const at = (side: string) => sides.includes(side);
  const middleX = !at("left") && !at("right");
  const middleY = !at("top") && !at("bottom");
  const inset = [
    at("top") ? `${y}px` : middleY ? `calc(50% + ${y}px)` : "auto",
    at("right") ? `${x}px` : "auto",
    at("bottom") ? `${y}px` : "auto",
    at("left") ? `${x}px` : middleX ? `calc(50% + ${x}px)` : "auto",
  ].join(" ");
  const layout = new LayoutStyle()
    .set(styles.layerItem, "inset", inset)
    .variable("layer-max", x > 0 && !middleX ? `calc(100% - ${x}px)` : "100%");
  if (middleX || middleY)
    layout.set(
      styles.shift,
      "shift",
      `${middleX ? "-50%" : "0"}, ${middleY ? "-50%" : "0"}`,
    );
  return renderBox(boxProps(props, layout));
}
