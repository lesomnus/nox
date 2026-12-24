import { createElement } from "react";
import type { ComponentPropsWithRef } from "react";
import styles from "./text.module.css";

export type TextProps = ComponentPropsWithRef<"span"> & {
  as?:
    | "span"
    | "p"
    | "strong"
    | "small"
    | "code"
    | "h1"
    | "h2"
    | "h3"
    | "h4"
    | "h5"
    | "h6";
  variant?: "body" | "heading" | "muted" | "mono";
  truncate?: boolean;
};

export function Text({
  as: Tag = "span",
  variant = "body",
  truncate,
  className = "",
  ...props
}: TextProps) {
  return createElement(Tag, {
    ...props,
    className: `${styles.text} ${styles[variant]} ${truncate ? styles.truncate : ""} ${className}`,
  });
}
