import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from "react";
import styles from "./press-target.module.css";

/** What makes a whole row or card one link or one button. */
export type PressTargetProps = Pick<
  AnchorHTMLAttributes<HTMLAnchorElement>,
  "href" | "target" | "rel"
> & {
  /**
   * Without `href` the whole surface is a button. With one it is a link, and a router can prevent
   * the default of the event. Presses of the actions do not come here.
   */
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  disabled?: boolean;
};

export const pressable = ({ href, onClick }: PressTargetProps) =>
  href !== undefined || onClick !== undefined;

/**
 * The title as a link or a button that covers the nearest positioned ancestor. Its name is the
 * title only, and other controls can be beside it, which a link around everything does not allow.
 */
export function PressTarget({
  href,
  target,
  rel,
  onClick,
  disabled,
  current,
  pressed,
  describedBy,
  children,
}: PressTargetProps & {
  describedBy?: string;
  /** The button stays pressed. */
  pressed?: boolean;
  current?: AnchorHTMLAttributes<HTMLAnchorElement>["aria-current"];
  children: ReactNode;
}) {
  const shared = {
    "aria-current": current,
    "aria-describedby": describedBy,
    className: styles.press,
    "data-nox-focus-ring": "inset",
  };
  if (href !== undefined)
    return disabled ? (
      <a {...shared} role="link" aria-disabled="true">
        {children}
      </a>
    ) : (
      <a {...shared} href={href} target={target} rel={rel} onClick={onClick}>
        {children}
      </a>
    );
  if (onClick)
    return (
      <button
        {...shared}
        type="button"
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
      >
        {children}
      </button>
    );
  return children;
}
