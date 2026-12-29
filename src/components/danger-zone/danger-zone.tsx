import { useId, type ComponentPropsWithRef, type ReactNode } from "react";
import { filled } from "../tone/tone";
import styles from "./danger-zone.module.css";

export type DangerZoneProps = Omit<
  ComponentPropsWithRef<"section">,
  "title"
> & {
  title: ReactNode;
  titleAs?: "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
  description?: ReactNode;
  /** One DangerZoneRow for each action. */
  children?: ReactNode;
};

export type DangerZoneRowProps = Omit<
  ComponentPropsWithRef<"div">,
  "children"
> & {
  /** What happens, such as "Delete this workspace". */
  label: ReactNode;
  /** What is lost, and whether it can be undone. */
  description?: ReactNode;
  /** A ConfirmButton, or a Button that opens a Dialog. Its text takes the danger color. */
  action?: ReactNode;
};

/** The part of a page for actions that destroy something. */
export function DangerZone({
  title,
  titleAs: Title = "h2",
  description,
  children,
  className = "",
  ...props
}: DangerZoneProps) {
  const id = useId();
  const named = props["aria-label"] != null || props["aria-labelledby"] != null;
  return (
    <section
      aria-labelledby={named ? undefined : id}
      {...props}
      className={`${styles.zone} ${className}`}
    >
      <div className={styles.heading}>
        <Title id={id} className={styles.title}>
          {title}
        </Title>
        {filled(description) && (
          <div className={styles.description}>{description}</div>
        )}
      </div>
      {children}
    </section>
  );
}

/** One action of a DangerZone. The button goes below the text when there is no room beside it. */
export function DangerZoneRow({
  label,
  description,
  action,
  className = "",
  ...props
}: DangerZoneRowProps) {
  return (
    <div {...props} className={`${styles.row} ${className}`}>
      <div className={styles.text}>
        <div className={styles.label}>{label}</div>
        {filled(description) && (
          <div className={styles.description}>{description}</div>
        )}
      </div>
      {filled(action) && <div className={styles.action}>{action}</div>}
    </div>
  );
}
