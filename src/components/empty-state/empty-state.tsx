import type { ComponentPropsWithRef, ReactNode } from "react";
import { filled } from "../tone/tone";
import styles from "./empty-state.module.css";

export type EmptyStateProps = Omit<
  ComponentPropsWithRef<"div">,
  "title" | "children"
> & {
  /** What is not here, such as "No members yet". */
  title: ReactNode;
  /** `p` where a heading makes no sense, such as in a menu. */
  titleAs?: "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p";
  /** Why it is empty, or what to do about it. */
  description?: ReactNode;
  /** A decorative icon or an illustration above the title. */
  icon?: ReactNode;
  /** Buttons or links. */
  actions?: ReactNode;
  /** Compact takes less height, for a table or a small panel. */
  size?: "default" | "compact";
};

/** What a place shows when it has nothing to show. */
export function EmptyState({
  title,
  titleAs: Title = "h3",
  description,
  icon,
  actions,
  size = "default",
  className = "",
  ...props
}: EmptyStateProps) {
  return (
    <div {...props} className={`${styles.empty} ${className}`} data-size={size}>
      {filled(icon) && (
        <div className={styles.icon} aria-hidden="true">
          {icon}
        </div>
      )}
      <div className={styles.text}>
        <Title className={styles.title}>{title}</Title>
        {filled(description) && (
          <div className={styles.description}>{description}</div>
        )}
      </div>
      {filled(actions) && <div className={styles.actions}>{actions}</div>}
    </div>
  );
}
