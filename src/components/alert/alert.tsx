import type { ComponentPropsWithRef, ReactNode } from "react";
import { XIcon } from "../../icons";
import { useUI } from "../../providers/ui-provider";
import { Button } from "../button/button";
import { filled, toneClass, type Tone } from "../tone/tone";
import styles from "./alert.module.css";

export type AlertProps = Omit<ComponentPropsWithRef<"div">, "title"> & {
  /**
   * What it is about. Warning and danger interrupt a screen reader, the others wait. Neutral has
   * no icon of its own.
   */
  tone?: Tone;
  /** The message in a few words. */
  title?: ReactNode;
  /** The rest of the message. */
  children?: ReactNode;
  /** Replaces the icon of the tone. `null` leaves it out. */
  icon?: ReactNode;
  /** Buttons or links about the message. */
  actions?: ReactNode;
  /** Shows a button that closes the message. The app removes the alert. */
  onDismiss?: () => void;
  /** The name of that button. */
  dismissLabel?: string;
};

const shapes = {
  info: "M8 7.3v3.4M8 5v0M13.5 8a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0Z",
  success:
    "m5.5 8.2 1.8 1.8 3.3-3.6M13.5 8a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0Z",
  warning: "M8 6.5v3M8 11.5v0M8 2.5 14 13H2z",
  danger: "M8 5v3.7M8 11v0M13.5 8a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0Z",
};

/** A message in the page, next to what it is about. It stays until the app takes it away. */
export function Alert({
  tone = "info",
  title,
  children,
  icon,
  actions,
  onDismiss,
  dismissLabel,
  className = "",
  ...props
}: AlertProps) {
  const { t } = useUI();
  return (
    <div
      role={tone === "warning" || tone === "danger" ? "alert" : "status"}
      {...props}
      className={`${styles.alert} ${toneClass(tone)} ${className}`}
      data-tone={tone}
    >
      {icon === undefined && tone !== "neutral" ? (
        <span className={styles.icon} aria-hidden="true">
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={shapes[tone]} />
          </svg>
        </span>
      ) : (
        filled(icon) && (
          <span className={styles.icon} aria-hidden="true">
            {icon}
          </span>
        )
      )}
      <div className={styles.content}>
        <div className={styles.text}>
          {filled(title) && <strong className={styles.title}>{title}</strong>}
          {filled(children) && <div>{children}</div>}
        </div>
        {filled(actions) && <div className={styles.actions}>{actions}</div>}
      </div>
      {onDismiss && (
        <Button
          type="button"
          className={styles.dismiss}
          aria-label={dismissLabel ?? t("Dismiss")}
          onClick={() => onDismiss()}
        >
          <XIcon size={14} />
        </Button>
      )}
    </div>
  );
}
