import type { ComponentPropsWithRef } from "react";
import styles from "../layout.module.css";

/** Takes the main-axis space its siblings leave over. */
export function Spacer({
  className = "",
  ...props
}: Omit<ComponentPropsWithRef<"div">, "children">) {
  return (
    <div
      aria-hidden="true"
      {...props}
      className={`${styles.spacer} ${className}`}
    />
  );
}
