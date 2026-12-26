import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Dialog, DialogBody, DialogHeader, DialogTitle } from "@lesomnus/nox";

export type Finding = {
  key: string;
  label: string;
  icon?: ReactNode;
  detail?: ReactNode;
  /** Shown above the first of its group. */
  group?: string;
  /** Why it cannot be chosen. Choosing it says so. */
  problem?: string;
  /** Stands first, and is chosen only on purpose: Enter takes the first of the others. */
  pinned?: boolean;
  run: () => unknown;
};

/** A list to search and choose from without leaving the keyboard. */
export function Finder({
  open,
  title,
  label,
  list,
  placeholder,
  empty,
  find,
  hint,
  stay = false,
  onEdit,
  onClose,
}: {
  open: boolean;
  title: string;
  label: string;
  list: string;
  placeholder: string;
  empty: string;
  find: (query: string) => Finding[];
  /** Below the list. */
  hint?: { text: string; problem?: boolean };
  /** `run` closes it, if that works out. */
  stay?: boolean;
  /** The query changed. */
  onEdit?: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  /** Undefined until somebody moves. */
  const [active, setActive] = useState<number>();
  const [refused, setRefused] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const options = useRef<HTMLUListElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(undefined);
    setRefused(undefined);
  }, [open]);
  const found = open ? find(query) : [];
  const below = refused ? { text: refused, problem: true } : hint;
  const first = Math.max(
    0,
    found.findIndex((item) => !item.pinned),
  );
  const index = Math.min(active ?? first, found.length - 1);
  const run = (item?: Finding) => {
    if (!item) return;
    setRefused(item.problem);
    if (item.problem) return;
    // First, because an action can open another dialog.
    if (!stay) onClose();
    item.run();
  };
  const go = (next: number) => {
    setActive(next);
    setRefused(undefined);
    options.current
      ?.querySelectorAll("[role=option]")
      [next]?.scrollIntoView({ block: "nearest" });
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      initialFocus={input}
      className="quick"
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <DialogBody>
        <input
          ref={input}
          role="combobox"
          aria-label={label}
          aria-expanded="true"
          aria-controls={id}
          aria-activedescendant={
            found[index] && `${id}-${encodeURIComponent(found[index].key)}`
          }
          aria-describedby={below && `${id}-hint`}
          aria-invalid={below?.problem || undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            onEdit?.();
            setActive(undefined);
            setRefused(undefined);
          }}
          onKeyDown={(e) => {
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (step && found.length) {
              e.preventDefault();
              go((index + step + found.length) % found.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              run(found[index]);
            }
          }}
        />
        <ul
          ref={options}
          id={id}
          role="listbox"
          aria-label={list}
          data-list={list}
        >
          {found.map((item, i) => (
            <li
              key={item.key}
              id={`${id}-${encodeURIComponent(item.key)}`}
              role="option"
              aria-label={item.label}
              aria-selected={i === index}
              aria-disabled={!!item.problem || undefined}
              aria-description={item.problem}
              title={item.problem}
              data-group={
                item.group !== found[i - 1]?.group ? item.group : undefined
              }
              onPointerMove={() => setActive(i)}
              onClick={() => run(item)}
            >
              {item.icon}
              <span>{item.label}</span>
              <small>{item.problem ?? item.detail}</small>
            </li>
          ))}
          {!found.length && <li className="panel-empty">{empty}</li>}
        </ul>
        {below && (
          <p
            id={`${id}-hint`}
            className="quick-hint"
            data-problem={below.problem}
            aria-live="polite"
          >
            {below.text}
          </p>
        )}
      </DialogBody>
    </Dialog>
  );
}
