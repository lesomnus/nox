import { Button, ButtonAnchor } from "../button/button";
import { filled } from "../tone/tone";
import type { LinkButtonProps } from "./link-button";
import styles from "./link-button.module.css";

const upRight = (
  <svg
    className={styles.trailing}
    aria-hidden="true"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M7 17 17 7M7 7h10v10" />
  </svg>
);

/** The arrow of a table link is a shape in the style sheet, see there. */
type Internal = {
  arrow?: "right" | "up-right";
  /** A native button with the look of a table link. It goes nowhere, so it has no arrow. */
  button?: boolean;
};

/** Also under ResourceLink, which has another arrow. The package does not export it. */
export function LinkButtonBase(props: LinkButtonProps & Internal) {
  const decoration = props.trailing != null && (
    <span className={styles.trailing} aria-hidden="true">
      {props.trailing}
    </span>
  );
  if (props.variant === "table") {
    const {
      variant,
      trailing,
      icon,
      leading,
      detail,
      inactive,
      plain,
      arrow = "up-right",
      button = false,
      pressTarget,
      children,
      className = "",
      ...anchor
    } = props;
    const hasIcon = icon != null && typeof icon !== "boolean";
    const pressLabel = hasIcon && pressTarget === undefined;
    const Element = (button ? Button : ButtonAnchor) as typeof ButtonAnchor;
    return (
      <Element
        {...anchor}
        pressTarget={pressLabel ? `.${styles.identity}` : pressTarget}
        className={`${styles.tableLink} ${className}`}
        data-table-link=""
        data-inactive={inactive || undefined}
        data-plain={plain || undefined}
        data-with-icon={hasIcon || undefined}
        data-arrow={trailing === undefined && !button ? arrow : undefined}
        data-link-label-press={pressLabel || undefined}
      >
        {leading}
        {hasIcon && <span className={styles.icon}>{icon}</span>}
        {detail == null ? (
          // One element less for each row of a long table.
          <span className={`${styles.identity} ${styles.title}`}>
            {children}
          </span>
        ) : (
          <span className={styles.identity}>
            <span className={styles.title}>{children}</span>
            <span className={styles.detail}>{detail}</span>
          </span>
        )}
        {decoration}
      </Element>
    );
  }
  const {
    variant,
    arrow: _arrow,
    button: _button,
    trailing: _trailing,
    children,
    className = "",
    ...anchor
  } = props;
  if (variant === "text")
    return (
      <a
        data-nox-focus-ring=""
        {...anchor}
        className={`${styles.text} ${className}`}
      >
        {children}
        {decoration}
      </a>
    );
  return (
    <a
      data-nox-focus-ring=""
      {...anchor}
      className={`${styles.link} ${className}`}
    >
      {/* Without a label the arrow is alone, and in the middle. */}
      {filled(children) && <span className={styles.label}>{children}</span>}
      {props.trailing === undefined ? upRight : decoration}
    </a>
  );
}
