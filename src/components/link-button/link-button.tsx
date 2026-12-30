import type { ComponentPropsWithRef, ReactNode } from "react";
import { ButtonAnchor, type ButtonAnchorProps } from "../button/button";
import styles from "./link-button.module.css";

type LinkProps = ComponentPropsWithRef<"a"> & {
  /** Trailing decoration; pass null to hide the default arrow. */
  trailing?: ReactNode;
};

export type TableLinkButtonProps = LinkProps &
  Pick<
    ButtonAnchorProps,
    "rowAware" | "effect" | "effectOptions" | "pressTarget"
  > & {
    variant: "table";
    /** A leading icon with a fixed size and inset. */
    icon?: ReactNode;
    leading?: ReactNode;
    detail?: ReactNode;
    /** Mute the surface without disabling navigation. */
    inactive?: boolean;
  };

export type LinkButtonProps =
  | (LinkProps & { variant?: "inline" })
  | TableLinkButtonProps;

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
type Arrow = { arrow?: "right" | "up-right" };

export function LinkButton(props: LinkButtonProps) {
  return <LinkButtonBase {...props} />;
}

export function LinkButtonBase(props: LinkButtonProps & Arrow) {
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
      arrow = "up-right",
      pressTarget,
      children,
      className = "",
      ...anchor
    } = props;
    const hasIcon = icon != null && typeof icon !== "boolean";
    const pressLabel = hasIcon && pressTarget === undefined;
    return (
      <ButtonAnchor
        {...anchor}
        pressTarget={pressLabel ? `.${styles.identity}` : pressTarget}
        className={`${styles.tableLink} ${className}`}
        data-table-link=""
        data-inactive={inactive || undefined}
        data-arrow={trailing === undefined ? arrow : undefined}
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
      </ButtonAnchor>
    );
  }
  const {
    variant,
    arrow: _arrow,
    trailing: _trailing,
    children,
    className = "",
    ...anchor
  } = props;
  return (
    <a
      data-nox-focus-ring=""
      {...anchor}
      className={`${styles.link} ${className}`}
    >
      <span className={styles.label}>{children}</span>
      {props.trailing === undefined ? upRight : decoration}
    </a>
  );
}
