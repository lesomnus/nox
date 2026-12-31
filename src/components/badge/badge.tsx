import type { ComponentPropsWithRef, ReactNode } from "react";
import { filled, toneClass, type Tone } from "../tone/tone";
import styles from "./badge.module.css";

export type BadgeProps = ComponentPropsWithRef<"span"> & {
  /** What the word means. The word has to say it as well. */
  tone?: Tone;
  /** The text sizes of the same names. */
  size?: "xs" | "sm" | "md";
  /** A dot in the color of the tone, for a state that goes on, such as "Online". */
  dot?: boolean;
  /** A decorative icon before the text. It replaces the dot. */
  icon?: ReactNode;
};

/** A word about the state of something. It is not a control. */
export function Badge({
  tone = "neutral",
  size = "sm",
  dot = false,
  icon,
  className = "",
  children,
  ...props
}: BadgeProps) {
  const marked = filled(icon) || dot;
  return (
    <span
      {...props}
      className={`${styles.badge} ${toneClass(tone)} ${marked ? "" : `${styles.plain} ${styles.label}`} ${className}`}
      data-size={size}
      data-tone={tone}
    >
      {filled(icon) ? (
        <span className={styles.icon} aria-hidden="true">
          {icon}
        </span>
      ) : (
        dot && <span className={styles.dot} aria-hidden="true" />
      )}
      {marked ? <span className={styles.label}>{children}</span> : children}
    </span>
  );
}
