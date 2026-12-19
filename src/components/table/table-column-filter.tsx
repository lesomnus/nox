import { useState } from "react";
import { useUI } from "../../providers/ui-provider";
import { Button, type ButtonProps } from "../button/button";
import { FindBarAction } from "../find-bar/find-bar";
import { useRecentChoices } from "../search-choice/search-choice";
import {
  SearchChoiceDialog,
  type SearchChoiceDialogProps,
} from "../search-choice/search-choice-dialog";
import type { ValueOption } from "../value-menu/value-menu";
import styles from "./table-column-filter.module.css";

export type TableFilterButtonProps = Omit<
  ButtonProps,
  "aria-pressed" | "children"
> & {
  label: string;
  active?: boolean;
};

/** A column heading that opens an app-owned filter. */
export function TableFilterButton({
  label,
  active = false,
  className = "",
  ...props
}: TableFilterButtonProps) {
  const { t } = useUI();
  return (
    <Button
      type="button"
      aria-label={t("Filter by {label}", { label: label.toLowerCase() })}
      aria-haspopup="dialog"
      {...props}
      aria-pressed={active}
      className={`${styles.trigger} ${className}`}
    >
      {label}
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill={active ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M2 3h12L9.5 8v4l-3 1V8z" />
      </svg>
    </Button>
  );
}

export type TableColumnFilterDialogProps<T extends ValueOption = ValueOption> =
  Omit<SearchChoiceDialogProps<T>, "actions" | "onChoose"> & {
    /** The empty string clears the filter. */
    value: string;
    onChange(value: string): void | Promise<unknown>;
  };

/** Mount separately when applying a filter replaces the table itself. */
export function TableColumnFilterDialog<T extends ValueOption>({
  value,
  onChange,
  className = "",
  ...props
}: TableColumnFilterDialogProps<T>) {
  const { t } = useUI();
  const [clearing, setClearing] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <SearchChoiceDialog
      {...props}
      busy={clearing || props.busy}
      unavailable={
        failed ? t("Action failed. Please try again.") : props.unavailable
      }
      title={
        props.title ??
        t("Filter by {label}", { label: props.label.toLowerCase() })
      }
      className={`${styles.dialog} ${className}`}
      onChoose={(option) => onChange(option.value)}
      actions={({ submit, canSubmit, pending }) => (
        <>
          {value && (
            <FindBarAction
              type="button"
              aria-label={t("Clear")}
              title={t("Clear")}
              disabled={pending || props.disabled}
              onClick={async (event) => {
                const anchor = event.currentTarget;
                setClearing(true);
                setFailed(false);
                try {
                  await onChange("");
                  props.onClose();
                } catch (error) {
                  if (props.onError) props.onError(error, anchor);
                  else setFailed(true);
                } finally {
                  setClearing(false);
                }
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="m4 4 8 8m0-8-8 8" />
              </svg>
            </FindBarAction>
          )}
          <FindBarAction
            type="button"
            aria-label={t("Apply")}
            title={t("Apply")}
            disabled={!canSubmit}
            onClick={submit}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M13 3v7H3m4-4-4 4 4 4" />
            </svg>
          </FindBarAction>
        </>
      )}
    />
  );
}

export type TableColumnFilterProps<T extends ValueOption = ValueOption> = Omit<
  TableColumnFilterDialogProps<T>,
  "open" | "onClose"
>;

/** A controlled filter value with a searchable picker and recent choices. */
export function TableColumnFilter<T extends ValueOption>({
  onClosed,
  ...props
}: TableColumnFilterProps<T>) {
  const stored = useRecentChoices(props.history ? undefined : props.historyKey);
  const [phase, setPhase] = useState<"open" | "closing">();
  return (
    <>
      <TableFilterButton
        label={props.label}
        active={!!props.value}
        title={props.value || undefined}
        disabled={props.disabled || props.busy}
        onClick={() => setPhase("open")}
      />
      {phase && (
        <TableColumnFilterDialog
          {...props}
          history={props.history ?? stored}
          open={phase === "open"}
          onClose={() => setPhase("closing")}
          onClosed={() => {
            setPhase(undefined);
            onClosed?.();
          }}
        />
      )}
    </>
  );
}
