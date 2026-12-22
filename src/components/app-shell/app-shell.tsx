import type { ComponentProps, ReactNode } from "react";
import styles from "./app-shell.module.css";

export type AppShellProps = ComponentProps<"div"> & {
  /** Pass a navigation landmark. The application owns its contents and mobile toggle. */
  navigation?: ReactNode;
};

/** One viewport, with an optional persistent rail and a bounded page slot. */
export function AppShell({
  navigation,
  children,
  className = "",
  ...props
}: AppShellProps) {
  return (
    <div {...props} className={`${styles.shell} ${className}`}>
      {navigation != null && (
        <div className={styles.navigation}>{navigation}</div>
      )}
      <div className={styles.workspace}>{children}</div>
    </div>
  );
}
