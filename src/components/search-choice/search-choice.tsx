import { useState, type ReactNode } from "react";
import { useUI } from "../../providers/ui-provider";
import { FormField } from "../form/form";
import { MenuItem } from "../menu-surface/menu-item";
import { ValueMenu, type ValueOption } from "../value-menu/value-menu";

const recentLimit = 5;
const noRecent: readonly string[] = [];

function readRecent(key: string | undefined): readonly string[] {
  if (key === undefined) return noRecent;
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(value)) {
      return value
        .filter((item): item is string => typeof item === "string")
        .slice(0, recentLimit);
    }
  } catch {
    // Storage can be unavailable. A mounted picker still remembers choices.
  }
  return noRecent;
}

export type RecentChoices = {
  recent: readonly string[];
  remember(value: string): void;
};

export function useRecentChoices(historyKey?: string): RecentChoices {
  const [history, setHistory] = useState(() => ({
    key: historyKey,
    recent: readRecent(historyKey),
  }));
  const recent =
    history.key === historyKey ? history.recent : readRecent(historyKey);

  function remember(value: string) {
    const next = [
      ...new Set([value, ...readRecent(historyKey), ...recent]),
    ].slice(0, recentLimit);
    setHistory({ key: historyKey, recent: next });
    if (historyKey === undefined) return;
    try {
      localStorage.setItem(historyKey, JSON.stringify(next));
    } catch {
      // Keep the in-memory history for this picker.
    }
  }

  return { recent, remember };
}

export type SearchChoiceProps = {
  label: string;
  placeholder: string;
  value: string;
  /** The local catalog, or the known recent and selected options for remote search. */
  options: readonly ValueOption[];
  /** An application-owned storage key. Only selected option values are saved. */
  historyKey?: string;
  /** Share history with a caller that has to resolve recent values into options. */
  history?: RecentChoices;
  /** Results already filtered by the caller for the current query. */
  search?: {
    results: readonly ValueOption[];
    onQueryChange(query: string): void;
    /** Why nothing was searched for, such as "Type at least 2 letters", instead of "No matches". */
    hint?: string;
  };
  /** Help below the field. */
  hint?: ReactNode;
  /** What is wrong with the choice. It takes the place of the hint. */
  error?: ReactNode;
  required?: boolean;
  disabled?: boolean;
  loading?: boolean;
  unavailable?: boolean;
  onChange(value: string): void;
  onClear?: () => void;
};

/** A searchable field with recent choices on an empty query. */
export function SearchChoice({
  label,
  placeholder,
  value,
  options,
  historyKey,
  history,
  search,
  hint,
  error,
  required = false,
  disabled = false,
  loading = false,
  unavailable = false,
  onChange,
  onClear,
}: SearchChoiceProps) {
  const { t } = useUI();
  const [query, setQuery] = useState("");
  const stored = useRecentChoices(historyKey);
  const { recent, remember } = history ?? stored;
  const byValue = new Map(options.map((option) => [option.value, option]));
  const recentOptions = recent
    .map((item) => byValue.get(item))
    .filter((option) => option !== undefined);
  const groups = query.trim()
    ? [{ items: [...(search?.results ?? options)] }]
    : [{ label: t("Recently selected"), items: recentOptions }];

  return (
    <FormField label={label} required={required} hint={hint} error={error}>
      <ValueMenu
        label={label}
        display={byValue.get(value)?.label ?? placeholder}
        value={value}
        searchable
        searchLoading={loading}
        searchError={unavailable ? t("Could not load choices") : undefined}
        emptyMessage={query.trim() ? search?.hint : undefined}
        filterOptions={search === undefined}
        onQueryChange={(next) => {
          setQuery(next);
          search?.onQueryChange(next);
        }}
        disabled={disabled}
        groups={groups}
        choose={(id) => {
          remember(id);
          onChange(id);
        }}
        footer={
          onClear === undefined || value === "" ? undefined : (
            <MenuItem type="button" onClick={onClear}>
              {t("Clear {label}", { label: label.toLowerCase() })}
            </MenuItem>
          )
        }
      />
    </FormField>
  );
}
