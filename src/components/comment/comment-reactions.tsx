import {
  useCallback,
  useEffect,
  useId,
  useState,
  type ComponentPropsWithRef,
} from "react";
import { useUI } from "../../providers/ui-provider";
import { Button, type ButtonProps } from "../button/button";
import { AnchoredMenu } from "../menu-surface/anchored-menu";
import { MenuScrollArea } from "../menu-surface/menu-scroll-area";
import { MenuItem } from "../menu-surface/menu-item";
import styles from "./comment.module.css";

type ReactionProps = {
  myReactions?: readonly string[];
  onToggle: (reaction: string) => void;
};
export type CommentReactionsProps = ReactionProps &
  Omit<ComponentPropsWithRef<"div">, "onToggle" | "children"> & {
    reactions: Readonly<Record<string, number>>;
    disabled?: boolean | ((reaction: string, selected: boolean) => boolean);
  };

export function CommentReactions({
  myReactions = [],
  reactions,
  disabled = false,
  onToggle,
  className = "",
  ...props
}: CommentReactionsProps) {
  const { t } = useUI();
  // Keep the previous count for the exit, including removal of the last pill.
  const [shown, setShown] = useState(reactions);
  useEffect(() => {
    if (
      Object.keys(shown).some((key) => shown[key] && !reactions[key]) &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      const timer = setTimeout(() => setShown(reactions), 150);
      return () => clearTimeout(timer);
    }
    setShown(reactions);
  }, [reactions, shown]);
  const keys = Object.keys({ ...shown, ...reactions }).filter(
    (key) => reactions[key] > 0 || shown[key] > 0,
  );
  if (!keys.length) return null;
  return (
    <div
      {...props}
      className={`${styles.reactions} ${className}`}
      data-comment="reactions"
    >
      {keys.map((key) => {
        const selected = myReactions.includes(key);
        const count = reactions[key] || shown[key];
        const label = t("React with {reaction}", { reaction: key });
        return (
          <Button
            key={key}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={selected}
            data-removing={!reactions[key] || undefined}
            disabled={
              !reactions[key] ||
              (typeof disabled === "function"
                ? disabled(key, selected)
                : disabled)
            }
            onClick={() => onToggle(key)}
          >
            <span className={styles.count} key={count}>
              {key} {count}
            </span>
          </Button>
        );
      })}
    </div>
  );
}

export type ReactionPickerProps = ReactionProps &
  Omit<ButtonProps, "onToggle" | "onClick"> & {
    choices: readonly string[];
  };

/** Controlled selection with a menu that returns focus to its trigger. */
export function ReactionPicker({
  choices,
  myReactions = [],
  onToggle,
  disabled,
  children,
  ...props
}: ReactionPickerProps) {
  const { t } = useUI();
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const unavailable = disabled || !choices.length;
  useEffect(() => {
    if (unavailable) setAnchor(null);
  }, [unavailable]);
  const close = useCallback(
    (restoreFocus?: boolean) => {
      setAnchor(null);
      if (restoreFocus) anchor?.focus({ preventScroll: true });
    },
    [anchor],
  );
  const label = props["aria-label"] ?? t("React");
  return (
    <>
      <Button
        type="button"
        title={label}
        aria-label={label}
        {...props}
        aria-haspopup="menu"
        disabled={unavailable}
        aria-expanded={!!anchor}
        aria-controls={anchor ? id : undefined}
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}
      >
        {children ?? (
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          >
            <path d="M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM8 10h.5m7 0h.5M8 14a5 5 0 0 0 8 0" />
          </svg>
        )}
      </Button>
      {anchor && (
        <AnchoredMenu
          anchor={anchor}
          id={id}
          label={label}
          className={styles.menu}
          close={close}
        >
          <MenuScrollArea
            scrollbarLabel={t("Scroll reactions")}
            contentClassName={styles.grid}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
                return;
              event.preventDefault();
              const items = [
                ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  '[role="menuitemcheckbox"]',
                ),
              ];
              const i = items.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              items[
                (i + (event.key === "ArrowLeft" ? -1 : 1) + items.length) %
                  items.length
              ]?.focus();
            }}
          >
            {choices.map((key) => (
              <MenuItem
                type="button"
                role="menuitemcheckbox"
                key={key}
                aria-label={t("React with {reaction}", { reaction: key })}
                aria-checked={myReactions.includes(key)}
                onClick={() => {
                  close(true);
                  return onToggle(key);
                }}
              >
                {key}
              </MenuItem>
            ))}
          </MenuScrollArea>
        </AnchoredMenu>
      )}
    </>
  );
}
