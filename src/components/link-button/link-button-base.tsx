import type { KeyboardEvent, PointerEvent } from "react";
import { Button, ButtonAnchor } from "../button/button";
import buttonStyles from "../button/button.module.css";
import { fitPressOf } from "../button/fit-press";
import { filled } from "../tone/tone";
import type { LinkButtonProps, TableLinkButtonProps } from "./link-button";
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
  if (props.variant === "table") return <TableLink {...props} />;
  const decoration = props.trailing != null && (
    <span className={styles.trailing} aria-hidden="true">
      {props.trailing}
    </span>
  );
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
      data-link-surface=""
      {...anchor}
      className={`${styles.link} ${className}`}
    >
      {/* Without a label the arrow is alone, and in the middle. */}
      {filled(children) && <span className={styles.label}>{children}</span>}
      {props.trailing === undefined ? upRight : decoration}
    </a>
  );
}

/** The whole text for the pointer, if the column is too narrow for it. */
function showCut(control: HTMLElement) {
  const cut = [...control.querySelectorAll<HTMLElement>("[data-cut]")].some(
    (text) => text.scrollWidth > text.clientWidth,
  );
  if (cut)
    control.title = [...control.querySelectorAll("[data-cut]")]
      .map((text) => text.textContent)
      .join("\n");
  else control.removeAttribute("title");
}

/**
 * A table has one in every row, so it has as few elements as it can and none of
 * the state and the effects of a Button. It gets those with the ink.
 */
function TableLink({
  variant: _variant,
  trailing,
  icon,
  leading,
  detail,
  inactive,
  plain,
  arrow = "up-right",
  button = false,
  pressTarget,
  rowAware,
  effect,
  effectOptions,
  children,
  className = "",
  ...anchor
}: TableLinkButtonProps & Internal) {
  const hasIcon = icon != null && typeof icon !== "boolean";
  const pressLabel = hasIcon && pressTarget === undefined;
  const target = pressLabel ? `.${styles.identity}` : pressTarget;
  const title = (
    <span className={`${styles.identity} ${styles.title}`} data-cut="">
      {children}
    </span>
  );
  const shared = {
    ...anchor,
    className: `${styles.tableLink} ${className}`,
    "data-table-link": "",
    "data-inactive": inactive || undefined,
    "data-plain": plain || undefined,
    "data-with-icon": hasIcon || undefined,
    "data-detail": detail != null || undefined,
    "data-arrow": trailing === undefined && !button ? arrow : undefined,
    "data-link-label-press": pressLabel || undefined,
    onPointerEnter: (event: PointerEvent<HTMLAnchorElement>) => {
      if (anchor.title === undefined) showCut(event.currentTarget);
      anchor.onPointerEnter?.(event);
    },
  };
  const bare =
    detail == null && !hasIcon && leading == null && trailing == null;
  const content = (
    <>
      {leading}
      {hasIcon && <span className={styles.icon}>{icon}</span>}
      {detail == null ? (
        title
      ) : (
        <span className={styles.identity}>
          <span className={styles.title} data-cut="">
            {children}
          </span>
          <span className={styles.detail} data-cut="">
            {detail}
          </span>
        </span>
      )}
      {trailing != null && (
        <span className={styles.trailing} aria-hidden="true">
          {trailing}
        </span>
      )}
    </>
  );
  if (effect === "sparkle" || effectOptions) {
    const Pressed = (button ? Button : ButtonAnchor) as typeof ButtonAnchor;
    return (
      <Pressed
        {...shared}
        rowAware={rowAware}
        effect={effect}
        effectOptions={effectOptions}
        pressTarget={target}
      >
        {content}
      </Pressed>
    );
  }
  const blocked =
    anchor["aria-disabled"] === true || anchor["aria-disabled"] === "true";
  const Element = (button ? "button" : "a") as "a";
  return (
    <Element
      data-nox-focus-ring=""
      {...(button && { type: "button" })}
      {...shared}
      data-row-aware={rowAware}
      className={`${buttonStyles.button} ${buttonStyles.anchor} ${shared.className}`}
      onClick={(event) => {
        if (blocked) {
          event.preventDefault();
          event.stopPropagation();
        } else anchor.onClick?.(event);
      }}
      onPointerDown={(event: PointerEvent<HTMLAnchorElement>) => {
        fitPressOf(event.currentTarget);
        anchor.onPointerDown?.(event);
      }}
      onKeyDown={(event: KeyboardEvent<HTMLAnchorElement>) => {
        fitPressOf(event.currentTarget);
        anchor.onKeyDown?.(event);
      }}
    >
      {bare ? (
        <span
          className={`${buttonStyles.button_content} button-content ${styles.identity} ${styles.title}`}
          data-cut=""
        >
          {children}
        </span>
      ) : (
        <span
          className={`${buttonStyles.button_content} button-content`}
          data-press-target={target}
        >
          {content}
        </span>
      )}
    </Element>
  );
}
