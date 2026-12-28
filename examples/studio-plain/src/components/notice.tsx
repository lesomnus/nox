import type { ReactNode } from "react";
import styles from "./notice.module.css";

export function Notice({ children }: { children?: ReactNode }) {
  return <div className={styles.notice}>{children}</div>;
}
