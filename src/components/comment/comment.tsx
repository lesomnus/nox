import {
  useId,
  useRef,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";
import { MoreIcon } from "../../icons/semantic";
import { useUI } from "../../providers/ui-provider";
import { Button } from "../button/button";
import { formatLocalDateTime } from "../date-time/date-time-format";
import styles from "./comment.module.css";

export type CommentProps = ComponentPropsWithRef<"article"> & {
  author: ReactNode;
  avatar?: ReactNode;
  metadata?: ReactNode;
  replyTo?: ReactNode;
  actions?: ReactNode;
  reactions?: ReactNode;
};

/** One comment. The host supplies its author, content, metadata and available actions. */
export function Comment({
  author,
  avatar,
  metadata,
  replyTo,
  actions,
  reactions,
  children,
  className = "",
  ...props
}: CommentProps) {
  return (
    <article
      aria-label={typeof author === "string" ? author : undefined}
      {...props}
      className={`${styles.comment} ${className}`}
      data-comment="item"
    >
      {avatar != null && <div className={styles.avatar}>{avatar}</div>}
      <div className={styles.content}>
        <header>
          <strong dir="auto">{author}</strong>
          {replyTo != null && (
            <span className={styles.replyTarget} data-comment="reply-target">
              <svg
                width="13"
                height="13"
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 5v7a3 3 0 0 0 3 3h13m-5-5 5 5-5 5" />
              </svg>
              {replyTo}
            </span>
          )}
          {metadata}
        </header>
        {children}
        {reactions}
      </div>
      {actions}
    </article>
  );
}

export type CommentActionsProps = ComponentPropsWithRef<"div">;

/** Hover with a pointer, tab into the group, or use the disclosure on touch screens. */
export function CommentActions({
  children,
  className = "",
  ...props
}: CommentActionsProps) {
  const { t } = useUI();
  const controls = useRef<HTMLDivElement>(null);
  const id = useId();
  return (
    <div className={styles.controls} ref={controls}>
      <Button
        type="button"
        className={styles.trigger}
        aria-label={t("Show comment actions")}
        aria-controls={props.id ?? id}
        onClick={() => {
          const bar = controls.current?.querySelector<HTMLElement>(
            '[data-comment="actions"]',
          );
          (
            bar?.querySelector<HTMLElement>("button:enabled, a[href]") ?? bar
          )?.focus({ preventScroll: true });
        }}
      >
        <MoreIcon />
      </Button>
      <div
        role="group"
        tabIndex={-1}
        aria-label={t("Comment actions")}
        id={id}
        {...props}
        className={`${styles.actions} ${className}`}
        data-comment="actions"
      >
        {children}
      </div>
    </div>
  );
}

export type CommentThreadProps = Omit<
  ComponentPropsWithRef<"div">,
  "onChange"
> & {
  count: number;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
};

/** Place immediately after the parent Comment. Children mount only when expanded. */
export function CommentThread({
  count,
  expanded,
  onExpandedChange,
  children,
  className = "",
  ...props
}: CommentThreadProps) {
  const { t } = useUI();
  const label = expanded
    ? t("Hide replies")
    : count === 1
      ? t("1 reply")
      : t("{count} replies", { count });
  if (!count && !expanded) return null;
  return (
    <div
      {...props}
      className={`${styles.thread} ${className}`}
      data-comment="thread"
    >
      {count > 0 && (
        <Button
          type="button"
          className={styles.toggle}
          aria-expanded={expanded}
          aria-label={label}
          title={label}
          onClick={() => onExpandedChange(!expanded)}
        >
          <svg
            width="16"
            height="16"
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.7"
          >
            <path d={expanded ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} />
          </svg>
          {count}
        </Button>
      )}
      {expanded && children}
    </div>
  );
}

/** For painted text layers built with DOM nodes instead of React elements. */
export const mentionClassName = styles.mention;
export type MentionProps = ComponentPropsWithRef<"span">;
export function Mention({ className = "", ...props }: MentionProps) {
  return (
    <span
      {...props}
      className={`${mentionClassName} ${className}`}
      data-comment="mention"
    />
  );
}

type Timestamp = Date | string | number;
export type CommentDateDividerProps = Omit<
  ComponentPropsWithRef<"time">,
  "dateTime"
> & {
  value: Timestamp;
  /** Omit to always show the date. Otherwise only a change of local day produces a divider. */
  previous?: Timestamp;
  locale?: string;
  /** The zone whose days count. Defaults to the one of UIProvider, then the browser. */
  timeZone?: string;
};
export function CommentDateDivider({
  value,
  previous,
  locale,
  timeZone,
  children,
  className = "",
  ...props
}: CommentDateDividerProps) {
  const ui = useUI();
  const zone = timeZone ?? ui.timeZone;
  const date = new Date(value);
  const before = previous === undefined ? undefined : new Date(previous);
  const day = (time: Date) => formatLocalDateTime(time, zone).split("T")[0];
  if (
    !Number.isFinite(date.getTime()) ||
    (before && Number.isFinite(before.getTime()) && day(date) === day(before))
  )
    return null;
  return (
    <time
      {...props}
      dateTime={date.toISOString()}
      className={`${styles.day} ${className}`}
      data-comment="day"
    >
      {children ??
        date.toLocaleDateString(locale ?? ui.locale ?? "en", {
          year: "numeric",
          month: "short",
          day: "numeric",
          timeZone: zone,
        })}
    </time>
  );
}
