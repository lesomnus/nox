import { useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { useUI } from "../../providers/ui-provider";
import { Dialog } from "../dialog/dialog";
import {
  FindBar,
  FindBarControls,
  FindBarIcon,
  FindBarInput,
  FindBarMessage,
} from "../find-bar/find-bar";
import { MenuItem, MenuGroupLabel } from "../menu-surface/menu-item";
import { MenuScrollArea } from "../menu-surface/menu-scroll-area";
import type { ValueOption } from "../value-menu/value-menu";
import { useRecentChoices, type RecentChoices } from "./search-choice";
import styles from "./search-choice-dialog.module.css";

export type SearchChoiceListProps<T extends ValueOption = ValueOption> = {
  label: string;
  placeholder?: string;
  options: readonly T[];
  historyKey?: string;
  history?: RecentChoices;
  inputRef?: RefObject<HTMLInputElement | null>;
  /** Supply results for this exact query when searching remotely. */
  search?: {
    query: string;
    onQueryChange(query: string): void;
    results: readonly T[];
  };
  busy?: boolean;
  disabled?: boolean;
  loading?: boolean;
  unavailable?: string | undefined;
  /** Render a submit button that follows the same selection as Enter. */
  actions?:
    | ReactNode
    | ((controls: {
        submit(): void;
        canSubmit: boolean;
        pending: boolean;
      }) => ReactNode);
  onChoose(option: T): void | Promise<unknown>;
  onEmptySubmit?(query: string): void;
  onError?(error: unknown, anchor: HTMLElement): void;
};

export type SearchChoiceDialogProps<T extends ValueOption = ValueOption> =
  SearchChoiceListProps<T> & {
    open: boolean;
    title?: string;
    className?: string;
    onClose(): void;
    onClosed?(): void;
  };

export function SearchChoiceDialog<T extends ValueOption>({
  open,
  title,
  className,
  onClose,
  onClosed,
  ...props
}: SearchChoiceDialogProps<T>) {
  const local = useRef<HTMLInputElement>(null);
  const input = props.inputRef ?? local;
  const stored = useRecentChoices(props.history ? undefined : props.historyKey);
  const [saving, setSaving] = useState(false);
  return (
    <Dialog
      open={open}
      frame={false}
      className={className}
      aria-label={title ?? props.label}
      initialFocus={input}
      dismissible={!saving && !props.busy}
      onClose={onClose}
      onClosed={onClosed}
    >
      <SearchChoiceList
        {...props}
        inputRef={input}
        history={props.history ?? stored}
        onChoose={async (option) => {
          setSaving(true);
          try {
            await props.onChoose(option);
            onClose();
          } finally {
            setSaving(false);
          }
        }}
      />
    </Dialog>
  );
}

/** The same picker inside a host-owned dialog, for example when queries should mount with the content. */
export function SearchChoiceList<T extends ValueOption>({
  label,
  placeholder,
  inputRef,
  options,
  historyKey,
  history,
  search,
  busy,
  disabled,
  loading,
  unavailable,
  actions,
  onChoose,
  onEmptySubmit,
  onError,
}: SearchChoiceListProps<T>) {
  const { t } = useUI();
  const id = useId();
  const localInput = useRef<HTMLInputElement>(null);
  const input = inputRef ?? localInput;
  const [localQuery, setQuery] = useState("");
  const query = search?.query ?? localQuery;
  const stored = useRecentChoices(history ? undefined : historyKey);
  const { recent, remember } = history ?? stored;
  const [active, setActive] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const pending = busy || saving;
  const term = query.trim().normalize("NFKC").toLowerCase();
  const tokens = term.split(/\s+/);
  const byId = new Map(options.map((option) => [option.value, option]));
  const remembered = recent
    .map((value) => byId.get(value))
    .filter((option) => option !== undefined);
  const choices = term
    ? (search?.results ??
      options.filter((option) => {
        const text = [
          option.label,
          option.value,
          option.searchText,
          option.description,
        ]
          .join(" ")
          .normalize("NFKC")
          .toLowerCase();
        return tokens.every((token) => text.includes(token));
      }))
    : [...remembered, ...options.filter((option) => option.value === "")];
  const selectable = choices.filter((option) => !option.disabled);
  const index = selectable.findIndex((option) => option.value === active);
  const optionId = (value: string) => id + "-" + encodeURIComponent(value);
  async function choose(option: T, anchor: HTMLElement) {
    if (pending || disabled || option.disabled || lock.current) return;
    lock.current = true;
    setSaving(true);
    setFailed(false);
    try {
      await onChoose(option);
      if (option.value) remember(option.value);
    } catch (error) {
      if (onError) onError(error, anchor);
      else setFailed(true);
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  const target = selectable[Math.max(0, index)];
  function submit(anchor: HTMLElement) {
    if (pending || disabled) return;
    if (target) void choose(target, anchor);
    else if (!loading && term) onEmptySubmit?.(query);
  }
  return (
    <FindBar
      className={styles.picker}
      data-nox-focus-ring={undefined}
      aria-label={t("{label} choices", { label })}
      aria-busy={!!pending}
    >
      <FindBarControls className={styles.controls}>
        <FindBarIcon />
        <FindBarInput
          ref={input}
          type="text"
          inputMode="search"
          role="combobox"
          aria-label={t("Search {label}", { label })}
          placeholder={placeholder ?? t("Search {label}", { label })}
          autoComplete="off"
          spellCheck={false}
          aria-controls={id}
          aria-expanded="true"
          aria-autocomplete="list"
          readOnly={pending || disabled}
          aria-activedescendant={
            index < 0 ? undefined : optionId(selectable[index].value)
          }
          value={query}
          onChange={(event) => {
            (search?.onQueryChange ?? setQuery)(event.currentTarget.value);
            setActive(undefined);
            setFailed(false);
          }}
          onKeyDown={(event) => {
            if (pending || disabled || event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              submit(event.currentTarget);
              return;
            }
            if (
              !selectable.length ||
              (event.key !== "ArrowDown" && event.key !== "ArrowUp")
            )
              return;
            event.preventDefault();
            const next =
              event.key === "ArrowDown"
                ? (index + 1) % selectable.length
                : index <= 0
                  ? selectable.length - 1
                  : index - 1;
            const value = selectable[next].value;
            setActive(value);
            event.currentTarget.ownerDocument
              .getElementById(optionId(value))
              ?.scrollIntoView({ block: "nearest" });
          }}
        />
        {typeof actions === "function"
          ? actions({
              submit: () => {
                if (input.current) submit(input.current);
              },
              canSubmit:
                !pending &&
                !disabled &&
                !!term &&
                !!(target || (!loading && onEmptySubmit)),
              pending: !!pending,
            })
          : actions}
      </FindBarControls>
      <MenuScrollArea
        id={id}
        role="listbox"
        aria-label={t("Search results")}
        scrollbarLabel={t("Scroll {label} choices", { label })}
        viewportClassName={styles.results}
        scrollbarOffset={-5}
      >
        {!term && remembered.length > 0 && (
          <MenuGroupLabel>{t("Recently selected")}</MenuGroupLabel>
        )}
        {choices.map((option) => (
          <MenuItem
            key={option.value}
            id={optionId(option.value)}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={!option.disabled && active === option.value}
            disabled={pending || disabled || option.disabled}
            icon={option.icon}
            trailing={option.trailing}
            onClick={(event) => void choose(option, event.currentTarget)}
          >
            <span className={styles.label}>
              {option.label}
              {option.description && <small>{option.description}</small>}
            </span>
          </MenuItem>
        ))}
        {failed ? (
          <FindBarMessage role="alert">
            {t("Action failed. Please try again.")}
          </FindBarMessage>
        ) : loading ? (
          <FindBarMessage role="status">{t("Loading…")}</FindBarMessage>
        ) : unavailable ? (
          <FindBarMessage role="status">{unavailable}</FindBarMessage>
        ) : (
          term &&
          !choices.length && (
            <FindBarMessage role="status">{t("No matches")}</FindBarMessage>
          )
        )}
      </MenuScrollArea>
    </FindBar>
  );
}
