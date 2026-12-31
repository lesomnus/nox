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
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { ChevronRightIcon } from "../../icons";
import { useMergedRef } from "../../primitives/use-below";
import type { PressTargetProps } from "../press-target/press-target";
import { filled } from "../tone/tone";
import styles from "./tree.module.css";

/** A record of a flat list for `items` of a Tree, which tells what it is in. */
export type TreeRecord = Omit<TreeItemProps, "value" | "children" | "id"> & {
  /** Becomes the `value` of the item. */
  id: string;
  /** The `id` of the record that this one is in. Null, undefined and an unknown one are the top. */
  parentId?: string | null;
};

export type TreeProps = Omit<
  ComponentPropsWithRef<"ul">,
  "onChange" | "defaultValue"
> & {
  /** The records as a server lists them, in place of TreeItems. Those in one record keep their order. */
  items?: readonly TreeRecord[];
  /** Compact rows are lower. */
  size?: "default" | "compact";
  /** The `value` of the chosen TreeItem, or null. Without it nothing can be chosen. */
  value?: string | null;
  onValueChange?: (value: string) => void;
  /** The `value` of every item that is open, if the app keeps them. */
  expanded?: readonly string[];
  /** What is open at first: a list, or `"all"` for everything, also what comes later. */
  defaultExpanded?: readonly string[] | "all";
  /** An item was opened or closed, such as to load what is in it. */
  onExpandedChange?: (value: string, expanded: boolean) => void;
};

export type TreeItemProps = Omit<
  ComponentPropsWithRef<"li">,
  "title" | "value" | "onClick"
> &
  PressTargetProps & {
    /** Tells the item apart from all others of the tree. */
    value: string;
    /** The name of the item. */
    title: ReactNode;
    /** A quieter text after the title, such as the kind. */
    description?: ReactNode;
    /** Before the title, such as an icon. */
    leading?: ReactNode;
    /** Something to look at in the end, such as a count or a Badge. */
    trailing?: ReactNode;
    /** The TreeItems in it. */
    children?: ReactNode;
  };

type Shared = {
  chosen: string | null | undefined;
  /** The item that Tab goes to. */
  stop: string | undefined;
  isOpen: (value: string) => boolean;
  toggle: (value: string, open: boolean) => void;
  choose: ((value: string) => void) | undefined;
  /** An item came, went or changed. */
  update: () => void;
};
const nothing = () => {};
/** An item on its own, such as on a canvas, is closed. */
const TreeContext = createContext<Shared>({
  chosen: undefined,
  stop: undefined,
  isOpen: () => false,
  toggle: nothing,
  choose: undefined,
  update: nothing,
});
const LevelContext = createContext(1);

const rowsOf = (tree: HTMLElement) =>
  [...tree.querySelectorAll<HTMLElement>('[role="treeitem"]')].filter(
    (row) => row.closest('[role="tree"]') === tree,
  );
const levelOf = (row: HTMLElement) => Number(row.ariaLevel);

/** The records that are in each other as TreeItems. One in a circle has no top and is at the top. */
function nested(items: readonly TreeRecord[]): ReactNode {
  const known = new Map(items.map((item) => [item.id, item]));
  const inside = new Map<string | undefined, TreeRecord[]>();
  for (const item of items) {
    let above = known.get(item.parentId ?? "");
    const seen = new Set<TreeRecord>();
    while (above && above !== item && !seen.has(above)) {
      seen.add(above);
      above = known.get(above.parentId ?? "");
    }
    const parent =
      above === item ? undefined : known.get(item.parentId ?? "")?.id;
    const siblings = inside.get(parent);
    if (siblings) siblings.push(item);
    else inside.set(parent, [item]);
  }
  const within = (parent?: string): ReactNode =>
    inside.get(parent)?.map(({ id, parentId: _, ...item }) => (
      <TreeItem key={id} {...item} value={id}>
        {within(id)}
      </TreeItem>
    ));
  return within();
}

/** Records in records, such as rooms in buildings. Items open and close, and one can be chosen. */
export function Tree({
  items,
  size = "default",
  value,
  onValueChange,
  expanded,
  defaultExpanded = [],
  onExpandedChange,
  className = "",
  onKeyDown,
  onFocus,
  children,
  ref,
  ...props
}: TreeProps) {
  const [element, attach] = useMergedRef(ref);
  // With "all" these are the ones that are closed.
  const [initial] = useState(defaultExpanded);
  const [listed, setListed] = useState<readonly string[]>(
    initial === "all" ? [] : initial,
  );
  const [focused, setFocused] = useState<string>();
  const [stop, setStop] = useState<string>();
  const typed = useRef({ text: "", at: 0 });
  const latest = useRef({ value, focused, onValueChange, onExpandedChange });
  useLayoutEffect(() => {
    latest.current = { value, focused, onValueChange, onExpandedChange };
  });

  const updating = useRef(false);
  const update = useCallback(() => {
    if (updating.current) return;
    updating.current = true;
    // Once for all items, after those that went are no longer in the document.
    queueMicrotask(() => {
      updating.current = false;
      if (!element.current) return;
      const { focused, value } = latest.current;
      const values = rowsOf(element.current)
        .filter((row) => row.ariaDisabled !== "true")
        .map((row) => row.dataset.value!);
      setStop(
        [focused, value, values[0]].find(
          (one) => one != null && values.includes(one),
        ) ?? undefined,
      );
    });
  }, [element]);
  useLayoutEffect(update, [value, focused, update]);

  const isOpen = useCallback(
    (item: string) =>
      expanded
        ? expanded.includes(item)
        : listed.includes(item) !== (initial === "all"),
    [expanded, listed, initial],
  );
  const toggle = useCallback(
    (item: string, open: boolean) => {
      setListed((all) => {
        const rest = all.filter((other) => other !== item);
        return open === (initial === "all") ? rest : [...rest, item];
      });
      latest.current.onExpandedChange?.(item, open);
    },
    [initial],
  );
  const chooses = onValueChange !== undefined;
  const choose = useMemo(
    () =>
      chooses
        ? (item: string) => latest.current.onValueChange?.(item)
        : undefined,
    [chooses],
  );

  function move(event: KeyboardEvent<HTMLUListElement>) {
    onKeyDown?.(event);
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    const all = rowsOf(event.currentTarget);
    const rows = all.filter((row) => row.ariaDisabled !== "true");
    const row = event.target as HTMLElement;
    const at = rows.indexOf(row);
    if (at < 0) return;
    const { key } = event;
    const now = event.timeStamp;
    const typing = now - typed.current.at < 500 && typed.current.text !== "";
    const starts = (text: string) => (other: HTMLElement) =>
      other
        .querySelector(`.${styles.text}`)
        ?.textContent?.trim()
        .toLowerCase()
        .startsWith(text);
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const open = row.ariaExpanded;
    let next: HTMLElement | undefined;
    // A space presses, unless it goes on with the name that somebody types.
    const spelling = typing && rows.some(starts(`${typed.current.text} `));
    if (key === "Enter" || (key === " " && !spelling)) row.click();
    else if (key === "ArrowDown") next = rows[at + 1];
    else if (key === "ArrowUp") next = rows[at - 1];
    else if (key === "Home") next = rows[0];
    else if (key === "End") next = rows.at(-1);
    else if (key === (rtl ? "ArrowLeft" : "ArrowRight")) {
      if (open === "false") toggle(row.dataset.value!, true);
      else if (open === "true" && levelOf(rows[at + 1] ?? row) > levelOf(row))
        next = rows[at + 1];
    } else if (key === (rtl ? "ArrowRight" : "ArrowLeft")) {
      if (open === "true") toggle(row.dataset.value!, false);
      else
        next = rows
          .slice(0, at)
          .filter((other) => levelOf(other) < levelOf(row))
          .at(-1);
    } else if (key.length === 1) {
      const text = (typing ? typed.current.text : "") + key.toLowerCase();
      typed.current = { text, at: now };
      // A first letter goes on from here, and a longer word can still mean this row.
      const from = text.length === 1 ? at + 1 : at;
      next = [...rows.slice(from), ...rows.slice(0, from)].find(starts(text));
    } else return;
    event.preventDefault();
    next?.focus();
  }

  const content = useMemo(
    () => (items ? nested(items) : children),
    [items, children],
  );
  const shared = useMemo<Shared>(
    () => ({ chosen: value, stop, isOpen, toggle, choose, update }),
    [value, stop, isOpen, toggle, choose, update],
  );
  return (
    <ul
      role="tree"
      {...props}
      ref={attach}
      className={`${styles.tree} ${className}`}
      data-size={size}
      onKeyDown={move}
      onFocus={(event) => {
        onFocus?.(event);
        const row = (event.target as HTMLElement).closest<HTMLElement>(
          '[role="treeitem"]',
        );
        if (row) setFocused(row.dataset.value);
      }}
    >
      <LevelContext.Provider value={1}>
        <TreeContext.Provider value={shared}>{content}</TreeContext.Provider>
      </LevelContext.Provider>
    </ul>
  );
}

/** One item of a Tree with the items in it. Its row is a link, a button, or what can be chosen. */
export function TreeItem({
  value,
  title,
  description,
  leading,
  trailing,
  href,
  target,
  rel,
  onClick,
  disabled = false,
  "aria-label": name,
  "aria-current": current,
  className = "",
  children,
  ...props
}: TreeItemProps) {
  const tree = useContext(TreeContext);
  const { update, toggle, choose, chosen } = tree;
  const level = useContext(LevelContext);
  const row = useRef<HTMLElement | null>(null);
  const group = useRef<HTMLUListElement>(null);
  const parent = Children.toArray(children).length > 0;
  const open = parent && tree.isOpen(value);
  const link = href !== undefined;
  const selected = chosen === value;
  useLayoutEffect(() => {
    update();
    return update;
  }, [update, value, disabled, open]);

  function press(event: MouseEvent<HTMLElement>) {
    const arrow = (event.target as HTMLElement).closest(`.${styles.arrow}`);
    if (parent && arrow && event.currentTarget.contains(arrow)) {
      // Not the link or the choice that the arrow is in.
      event.preventDefault();
      event.stopPropagation();
      // The focus does not go away with the items.
      if (open && group.current?.contains(document.activeElement))
        row.current?.focus();
      toggle(value, !open);
      return;
    }
    if (disabled) return event.preventDefault();
    onClick?.(event);
    if (event.defaultPrevented) return;
    if (choose) choose(value);
    else if (!link && !onClick && parent) toggle(value, !open);
  }

  const shared = {
    role: "treeitem",
    "aria-level": level,
    "aria-expanded": parent ? open : undefined,
    "aria-selected":
      choose && chosen !== undefined && !disabled ? selected : undefined,
    "aria-disabled": disabled || undefined,
    "aria-label": name,
    "aria-current": current,
    tabIndex: disabled ? undefined : tree.stop === value ? 0 : -1,
    "data-value": value,
    "data-press": parent || link || !!onClick || !!choose || undefined,
    "data-current": (current && current !== "false") || undefined,
    "data-nox-focus-ring": "inset",
    className: styles.row,
    style: { "--nox-tree-level": level - 1 } as CSSProperties,
    onClick: press,
  };
  const content = (
    <>
      <span className={styles.arrow} data-open={open || undefined}>
        {parent && <ChevronRightIcon />}
      </span>
      {filled(leading) && <span className={styles.leading}>{leading}</span>}
      <span className={styles.text}>
        <span>{title}</span>
        {filled(description) && (
          <>
            {" "}
            <span className={styles.description}>{description}</span>
          </>
        )}
      </span>
      {filled(trailing) && <span className={styles.trailing}>{trailing}</span>}
    </>
  );
  return (
    <li
      role="none"
      {...props}
      className={`${styles.item} ${className}`}
      data-disabled={disabled || undefined}
    >
      {link && !disabled ? (
        <a
          {...shared}
          ref={(node) => {
            row.current = node;
          }}
          href={href}
          target={target}
          rel={rel}
        >
          {content}
        </a>
      ) : (
        <div
          {...shared}
          ref={(node) => {
            row.current = node;
          }}
        >
          {content}
        </div>
      )}
      {open && (
        <ul ref={group} role="none" className={styles.group}>
          <LevelContext.Provider value={level + 1}>
            {children}
          </LevelContext.Provider>
        </ul>
      )}
    </li>
  );
}
