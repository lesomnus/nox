import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Dialog, DialogBody, DialogHeader, DialogTitle } from "@lesomnus/nox";

export type Finding = {
  key: string;
  label: string;
  icon?: ReactNode;
  detail?: ReactNode;
  /** Shown above the first of its group. */
  group?: string;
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
  onClose,
}: {
  open: boolean;
  title: string;
  label: string;
  list: string;
  placeholder: string;
  empty: string;
  find: (query: string) => Finding[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const options = useRef<HTMLUListElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
  }, [open]);
  const found = open ? find(query) : [];
  const index = Math.min(active, found.length - 1);
  const run = (item?: Finding) => {
    if (!item) return;
    // First, because an action can open another dialog.
    onClose();
    item.run();
  };
  const go = (next: number) => {
    setActive(next);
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
          aria-activedescendant={found[index] && `${id}-${found[index].key}`}
          placeholder={placeholder}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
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
        <ul ref={options} id={id} role="listbox" aria-label={list}>
          {found.map((item, i) => (
            <li
              key={item.key}
              id={`${id}-${item.key}`}
              role="option"
              aria-label={item.label}
              aria-selected={i === index}
              data-group={
                item.group !== found[i - 1]?.group ? item.group : undefined
              }
              onPointerMove={() => setActive(i)}
              onClick={() => run(item)}
            >
              {item.icon}
              <span>{item.label}</span>
              <small>{item.detail}</small>
            </li>
          ))}
          {!found.length && <li className="panel-empty">{empty}</li>}
        </ul>
      </DialogBody>
    </Dialog>
  );
}
