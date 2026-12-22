import {
  FindBar,
  FindBarControls,
  FindBarIcon,
  FindBarInput,
} from "../find-bar/find-bar";
import type { ComponentProps, ReactNode } from "react";
import styles from "./page-toolbar.module.css";

export function PageToolbar({
  children,
  actions,
  center,
  className = "",
  ...props
}: ComponentProps<"header"> & { actions?: ReactNode; center?: ReactNode }) {
  return (
    <header
      {...props}
      data-centered={center != null || undefined}
      className={`${styles.toolbar} ${className}`}
    >
      <div className={styles.content}>{children}</div>
      {center != null && <div className={styles.center}>{center}</div>}
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}

/** Compact search for the centered toolbar slot. */
export function PageSearch(props: ComponentProps<typeof FindBarInput>) {
  return (
    <FindBar className={styles.search}>
      <FindBarControls className={styles.searchControls}>
        <FindBarIcon />
        <FindBarInput
          {...props}
          className={`${styles.searchInput} ${props.className ?? ""}`}
        />
      </FindBarControls>
    </FindBar>
  );
}
