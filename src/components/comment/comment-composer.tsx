import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type ReactNode,
  type ChangeEventHandler,
} from "react";
import { CancelIcon } from "../../icons/semantic";
import { useUI } from "../../providers/ui-provider";
import { Button } from "../button/button";
import styles from "./comment.module.css";

export type CommentComposerProps = Omit<
  ComponentPropsWithRef<"form">,
  "children" | "onChange" | "onSubmit"
> & {
  label: string;
  submitLabel: string;
  value: string;
  onChange: ChangeEventHandler<HTMLTextAreaElement>;
  onSubmit: (value: string) => void;
  disabled?: boolean;
  busy?: boolean;
  submitDisabled?: boolean;
  onCancel?: () => void;
  submitIcon?: ReactNode;
  toolbar?: ReactNode;
  status?: ReactNode;
  suggestions?: ReactNode;
  /** An optional text-preserving layer for syntax coloring. Keep the native text and caret metrics. */
  decorate?: (value: string) => DocumentFragment | undefined;
  inputProps?: Omit<
    ComponentPropsWithRef<"textarea">,
    | "value"
    | "defaultValue"
    | "children"
    | "disabled"
    | "autoFocus"
    | "onChange"
  >;
};

export function CommentComposer({
  label,
  submitLabel,
  value,
  onChange,
  onSubmit,
  submitDisabled,
  disabled,
  busy,
  onCancel,
  submitIcon,
  toolbar,
  status,
  suggestions,
  decorate,
  inputProps = {},
  autoFocus,
  className = "",
  ...props
}: CommentComposerProps) {
  const { t } = useUI();
  const input = useRef<HTMLTextAreaElement>(null);
  const source = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  const { ref, onKeyDown, onScroll, readOnly, ...attributes } = inputProps;
  useImperativeHandle(ref, () => input.current!, []);
  const invalid =
    disabled || busy || readOnly || submitDisabled || !value.trim();

  useLayoutEffect(() => {
    const field = input.current!;
    const layer = source.current!;
    const fragment = decorate?.(value);
    if (fragment) layer.replaceChildren(fragment);
    else layer.replaceChildren();
    const fit = () => {
      field.style.height = "auto";
      field.style.height = field.scrollHeight + "px";
      layer.scrollTop = field.scrollTop;
    };
    fit();
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width === field.clientWidth) return;
      width = field.clientWidth;
      fit();
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [value, decorate]);

  useEffect(() => {
    if (!autoFocus) {
      focused.current = false;
      return;
    }
    if (disabled || focused.current) return;
    input.current!.focus({ preventScroll: !onCancel });
    focused.current = true;
  }, [autoFocus, disabled, onCancel]);

  return (
    <form
      aria-label={label}
      {...props}
      className={`${styles.composer} ${className}`}
      data-comment="composer"
      onSubmit={(event) => {
        event.preventDefault();
        if (!invalid) onSubmit(value);
      }}
    >
      {onCancel && (
        <Button
          type="button"
          className={styles.cancel}
          aria-label={t("Cancel")}
          title={t("Cancel")}
          variant="solid"
          onClick={onCancel}
          disabled={busy}
        >
          <CancelIcon />
        </Button>
      )}
      {suggestions && <div className={styles.suggestions}>{suggestions}</div>}
      <div className={styles.input} data-comment="input">
        <div
          ref={source}
          className={styles.source}
          data-comment="source"
          dir="auto"
          aria-hidden="true"
          data-trailing-line={value.endsWith("\n") || undefined}
        />
        <textarea
          ref={input}
          rows={1}
          dir="auto"
          aria-label={label}
          placeholder={label}
          {...attributes}
          value={value}
          disabled={disabled}
          readOnly={busy || readOnly}
          onChange={onChange}
          onScroll={(e) => {
            source.current!.scrollTop = e.currentTarget.scrollTop;
            onScroll?.(e);
          }}
          onKeyDown={(e) => {
            onKeyDown?.(e);
            if (
              e.defaultPrevented ||
              e.nativeEvent.isComposing ||
              e.keyCode === 229
            )
              return;
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            } else if (e.key === "Escape" && onCancel && !busy) {
              e.preventDefault();
              e.stopPropagation();
              onCancel();
            }
          }}
        />
      </div>
      <div className={styles.submit} data-comment="submit">
        {toolbar}
        <div className={styles.sendActions} data-comment="send-actions">
          {status}
          <Button
            type="submit"
            className={styles.send}
            aria-label={submitLabel}
            title={submitLabel}
            disabled={invalid}
            loading={busy}
          >
            {submitIcon ?? (
              <svg
                aria-hidden="true"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 20V4M5 11l7-7 7 7" />
              </svg>
            )}
          </Button>
        </div>
      </div>
    </form>
  );
}

export type CommentFormatToolbarProps = Omit<
  ComponentPropsWithRef<"div">,
  "children" | "onSelect"
> & {
  items: readonly { value: string; label: string; icon: ReactNode }[];
  onSelect: (value: string) => void;
  disabled?: boolean;
};

export function CommentFormatToolbar({
  items,
  onSelect,
  disabled,
  className = "",
  style,
  onKeyDown,
  ...props
}: CommentFormatToolbarProps) {
  const { t } = useUI();
  const [tabStop, setTabStop] = useState(0);
  if (!items.length) return null;
  return (
    <div
      role="toolbar"
      aria-label={t("Formatting")}
      {...props}
      data-comment="format-toolbar"
      className={`${styles.toolbar} ${className}`}
      style={{
        flexBasis: items.length * 24,
        maxWidth: items.length * 32,
        ...style,
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        const count = items.length;
        let next;
        switch (event.key) {
          case "ArrowLeft":
            next = (tabStop + count - 1) % count;
            break;
          case "ArrowRight":
            next = (tabStop + 1) % count;
            break;
          case "Home":
            next = 0;
            break;
          case "End":
            next = count - 1;
            break;
          default:
            return;
        }
        event.preventDefault();
        event.currentTarget.querySelectorAll("button")[next].focus();
      }}
    >
      {items.map(({ value, label, icon }, i) => (
        <Button
          key={value}
          type="button"
          aria-label={label}
          title={label}
          disabled={disabled}
          tabIndex={i === Math.min(tabStop, items.length - 1) ? 0 : -1}
          onFocus={() => setTabStop(i)}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onSelect(value)}
        >
          {icon}
        </Button>
      ))}
    </div>
  );
}
