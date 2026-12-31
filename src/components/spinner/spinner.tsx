import type { ComponentPropsWithRef, ReactNode } from "react";
import { useUI } from "../../providers/ui-provider";
import styles from "./spinner.module.css";

export type SpinnerProps = Omit<ComponentPropsWithRef<"span">, "children"> & {
  /** What is awaited, beside the ring. Without it a screen reader hears "Loading…". */
  children?: ReactNode;
};

/** Something is on its way and nobody knows how long, such as at the start of an app. */
export function Spinner({ children, className = "", ...props }: SpinnerProps) {
  const { t } = useUI();
  return (
    <span role="status" {...props} className={`${styles.spinner} ${className}`}>
      <span className={styles.ring} aria-hidden="true" />
      {children ?? <span className={styles.spoken}>{t("Loading…")}</span>}
    </span>
  );
}
