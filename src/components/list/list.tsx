import {
  Children,
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { CheckIcon } from "../../icons";
import { useUI } from "../../providers/ui-provider";
import { Alert } from "../alert/alert";
import { Button } from "../button/button";
import { EmptyState } from "../empty-state/empty-state";
import { Skeleton } from "../skeleton/skeleton";
import { useMergedRef } from "../../primitives/use-below";
import { CheckboxIndicator } from "../checkbox/checkbox";
import {
  pressable,
  PressTarget,
  type PressTargetProps,
} from "../press-target/press-target";
import { readQuery, type QueryState } from "../query-state";
import { filled } from "../tone/tone";
import styles from "./list.module.css";

type SelectionProps =
  | {
      /** Rows that a person chooses from. Without it the list only shows them. */
      selection?: undefined;
      value?: undefined;
      onValueChange?: undefined;
    }
  | {
      selection: "single";
      /** The `value` of the chosen ListItem. */
      value: string | null;
      onValueChange: (value: string) => void;
    }
  | {
      selection: "multiple";
      /** The `value` of every chosen ListItem. */
      value: readonly string[];
      onValueChange: (value: string[]) => void;
    };

export type ListProps = Omit<
  ComponentPropsWithRef<"ul">,
  "onChange" | "defaultValue"
> & {
  /** Compact rows are lower. */
  size?: "default" | "compact";
  /** Lines between the rows. */
  dividers?: boolean;
  /** What reads the rows, `{ data, error, refetch }`, in place of `pending`, `error` and `onRetry`. */
  query?: QueryState;
  /** Placeholders until there are rows. Rows that are there already stay. */
  pending?: boolean;
  /** What the list says without rows. A text gets the look of an EmptyState. */
  empty?: ReactNode;
  /** Why the rows could not be read. It takes the place of `empty`. */
  error?: ReactNode;
  /** A button after the error that reads them again. */
  onRetry?: () => void;
} & SelectionProps;

export type ListItemProps = Omit<
  ComponentPropsWithRef<"li">,
  "title" | "value" | "children" | "onClick"
> &
  PressTargetProps & {
    /** The name of the row, and of its link or button. It has no other link inside. */
    title: ReactNode;
    /** A second line. A link in it works on its own, also if the row is one. */
    description?: ReactNode;
    /** Before the text, such as an Avatar or an icon. */
    leading?: ReactNode;
    /** Short facts at the end, such as a date. They go below the text when it gets narrow. */
    metadata?: ReactNode;
    /** Something to look at after the metadata, such as a Badge or an arrow. */
    trailing?: ReactNode;
    /** Buttons and menus at the end. A row in a list with `selection` cannot have any. */
    actions?: ReactNode;
    /** Where the ends are beside a tall row: at its middle, or in line with the title. */
    align?: "center" | "start";
    /** Keep the title and the description on one line each. */
    truncate?: boolean;
    /** What a List with `selection` gives to `onValueChange`. */
    value?: string;
  };

type Choice = {
  multiple: boolean;
  chosen: readonly string[];
  /** The option that Tab goes to. */
  stop: string | undefined;
  choose: (value: string) => void;
  /** An option came, went or changed. */
  update: () => void;
};
const ChoiceContext = createContext<Choice | null>(null);

const optionsOf = (list: HTMLElement) =>
  [...list.querySelectorAll<HTMLElement>('[role="option"]')].filter(
    (option) =>
      option.closest('[role="listbox"]') === list &&
      option.getAttribute("aria-disabled") !== "true",
  );

/** Rows about records that are not a table. With `selection` it is a listbox. */
export function List({
  size = "default",
  dividers = false,
  query,
  empty,
  selection,
  value,
  onValueChange,
  className = "",
  onKeyDown,
  onFocus,
  children,
  ref,
  pending: waiting,
  error: failure,
  onRetry: retry,
  ...props
}: ListProps) {
  const { pending, error, onRetry } = readQuery(query, {
    pending: waiting,
    error: failure,
    onRetry: retry,
  });
  const [element, attach] = useMergedRef(ref);
  const { t } = useUI();
  const filledList = Children.toArray(children).length > 0;
  const [focused, setFocused] = useState<string>();
  const [stop, setStop] = useState<string>();
  const typed = useRef({ text: "", at: 0 });
  const multiple = selection === "multiple";
  const chosen = useMemo(
    () => (Array.isArray(value) ? value : value ? [value] : []) as string[],
    [value],
  );

  // The handlers of the app change with every render, and the rows need not.
  const latest = useRef({ chosen, multiple, focused, onValueChange });
  useLayoutEffect(() => {
    latest.current = { chosen, multiple, focused, onValueChange };
  });
  const updating = useRef(false);
  const update = useCallback(() => {
    if (updating.current) return;
    updating.current = true;
    // Once for all rows, after those that went are no longer in the document.
    queueMicrotask(() => {
      updating.current = false;
      if (!element.current) return;
      const { focused, chosen } = latest.current;
      const values = optionsOf(element.current).map((o) => o.dataset.value!);
      setStop(
        [focused, ...chosen, values[0]].find(
          (option) => option !== undefined && values.includes(option),
        ),
      );
    });
  }, [element]);
  useLayoutEffect(() => {
    if (selection) update();
  }, [selection, chosen, focused, update]);
  const choose = useCallback((option: string) => {
    const { chosen, multiple, onValueChange } = latest.current;
    if (multiple)
      (onValueChange as (value: string[]) => void)?.(
        chosen.includes(option)
          ? chosen.filter((other) => other !== option)
          : [...chosen, option],
      );
    else (onValueChange as (value: string) => void)?.(option);
  }, []);

  function move(event: KeyboardEvent<HTMLUListElement>) {
    onKeyDown?.(event);
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    const options = optionsOf(event.currentTarget);
    const at = options.indexOf(event.target as HTMLElement);
    if (at < 0) return;
    const { key } = event;
    const now = event.timeStamp;
    const typing = now - typed.current.at < 500 && typed.current.text !== "";
    const starts = (text: string) => (option: HTMLElement) =>
      option
        .querySelector(`.${styles.title}`)
        ?.textContent?.trim()
        .toLowerCase()
        .startsWith(text);
    let next: HTMLElement | undefined;
    // A space chooses, unless it goes on with the name that somebody types.
    const spelling = typing && options.some(starts(`${typed.current.text} `));
    if (key === "Enter" || (key === " " && !spelling))
      choose(options[at].dataset.value!);
    else if (key === "ArrowDown") next = options[at + 1];
    else if (key === "ArrowUp") next = options[at - 1];
    else if (key === "Home") next = options[0];
    else if (key === "End") next = options.at(-1);
    else if (key.length === 1) {
      const text = (typing ? typed.current.text : "") + key.toLowerCase();
      typed.current = { text, at: now };
      // A first letter goes on from here, and a longer word can still mean this row.
      const from = text.length === 1 ? at + 1 : at;
      next = [...options.slice(from), ...options.slice(0, from)].find(
        starts(text),
      );
    } else return;
    event.preventDefault();
    next?.focus();
  }

  const choice = useMemo(
    () => (selection ? { multiple, chosen, stop, choose, update } : null),
    [selection, multiple, chosen, stop, choose, update],
  );
  return (
    <ul
      // Without a marker, Safari takes the meaning of a list away.
      role={selection && filledList ? "listbox" : "list"}
      aria-multiselectable={(multiple && filledList) || undefined}
      aria-busy={pending || undefined}
      {...props}
      ref={attach}
      className={`${styles.list} ${className}`}
      data-size={size}
      data-dividers={dividers || undefined}
      onKeyDown={selection ? move : onKeyDown}
      onFocus={(event) => {
        onFocus?.(event);
        const option = (event.target as HTMLElement).closest<HTMLElement>(
          '[role="option"]',
        );
        if (selection && option) setFocused(option.dataset.value);
      }}
    >
      <ChoiceContext.Provider value={choice}>{children}</ChoiceContext.Provider>
      {filled(error) ? (
        <li
          className={styles.notice}
          role={selection && filledList ? "none" : undefined}
        >
          <Alert
            tone="danger"
            actions={
              onRetry && (
                <Button
                  size="compact"
                  variant="outline"
                  onClick={() => onRetry()}
                >
                  {t("Retry")}
                </Button>
              )
            }
          >
            {error}
          </Alert>
        </li>
      ) : filledList ? null : pending ? (
        Array.from({ length: 3 }, (_, index) => (
          <li key={index} className={styles.item} aria-hidden="true">
            <div className={styles.waiting}>
              <Skeleton animated={false} width="40%" />
              <Skeleton animated={false} width="65%" />
            </div>
          </li>
        ))
      ) : (
        filled(empty) && (
          <li className={styles.notice}>
            {typeof empty === "string" ? (
              <EmptyState size="compact" titleAs="p" title={empty} />
            ) : (
              empty
            )}
          </li>
        )
      )}
    </ul>
  );
}

const plain = (node: ReactNode) =>
  typeof node === "string" ? node : undefined;

/** One row of a List: plain, a link, a button, or an option of a list with `selection`. */
export function ListItem({
  title,
  description,
  leading,
  metadata,
  trailing,
  actions,
  align = "center",
  truncate = true,
  value,
  href,
  target,
  rel,
  onClick,
  disabled = false,
  "aria-current": current,
  className = "",
  ...props
}: ListItemProps) {
  const choice = useContext(ChoiceContext);
  const update = choice?.update;
  useLayoutEffect(() => {
    update?.();
    return update;
  }, [update, value, disabled]);
  const press = { href, target, rel, onClick, disabled };
  const option = choice && value !== undefined;
  const selected = !!option && choice.chosen.includes(value);
  const end = filled(metadata) || filled(trailing);
  return (
    <li
      {...props}
      {...(option && {
        role: "option",
        "aria-selected": selected,
        "aria-disabled": disabled || undefined,
        tabIndex: disabled ? undefined : choice.stop === value ? 0 : -1,
        "data-value": value,
        "data-nox-focus-ring": "inset",
        onClick: () => {
          if (!disabled) choice.choose(value);
        },
      })}
      className={`${styles.item} ${className}`}
      data-press={option || (!choice && pressable(press)) || undefined}
      data-current={(current && current !== "false") || undefined}
      data-disabled={disabled || undefined}
      data-align={align === "start" ? align : undefined}
      data-truncate={truncate || undefined}
    >
      {option && choice.multiple && <CheckboxIndicator checked={selected} />}
      {filled(leading) && (
        <div className={styles.leading} data-press-surface="">
          {leading}
        </div>
      )}
      <div className={styles.content} data-press-surface="">
        <div className={styles.text}>
          <div
            className={styles.title}
            title={truncate ? plain(title) : undefined}
          >
            {choice ? (
              title
            ) : (
              <PressTarget {...press} current={current}>
                {title}
              </PressTarget>
            )}
          </div>
          {filled(description) && (
            <div
              className={styles.description}
              title={truncate ? plain(description) : undefined}
            >
              {description}
            </div>
          )}
        </div>
        {end && (
          <div className={styles.end}>
            {filled(metadata) && (
              <div className={styles.metadata}>{metadata}</div>
            )}
            {trailing}
          </div>
        )}
      </div>
      {option && !choice.multiple && (
        <CheckIcon className={styles.check} data-selected={selected} />
      )}
      {!choice && filled(actions) && (
        <div className={styles.actions}>{actions}</div>
      )}
    </li>
  );
}
