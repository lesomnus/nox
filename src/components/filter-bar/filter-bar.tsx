import {
  useId,
  useState,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";
import { ChevronRightIcon } from "../../icons";
import { useBelow, useMergedRef } from "../../primitives/use-below";
import { useUI } from "../../providers/ui-provider";
import { Button } from "../button/button";
import { filled } from "../tone/tone";
import styles from "./filter-bar.module.css";

export type FilterBarProps = ComponentPropsWithRef<"div"> & {
  /** The filters, such as FormFields. They share the row, and go behind a button when it is narrow. */
  children?: ReactNode;
  /** What is always there, such as the field to search with. */
  search?: ReactNode;
  /** Buttons that are always there, such as one that reads again. */
  actions?: ReactNode;
  /** How many filters are set. The button says so, because the filters behind it cannot be seen. */
  active?: number;
  /** The filters go behind the button at or below this width of the bar, in CSS pixels. */
  collapseAt?: number;
  /** The text of the button. */
  label?: ReactNode;
};

/** What narrows a list, above it: in a row, or on a phone behind one button. */
export function FilterBar({
  children,
  search,
  actions,
  active = 0,
  collapseAt = 560,
  label,
  className = "",
  ref,
  ...props
}: FilterBarProps) {
  const { t, locale } = useUI();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [element, attach] = useMergedRef(ref);
  // `below` is exclusive, and `collapseAt` means the same as in SectionGroup.
  const { collapsed = false } = useBelow<{ collapsed: boolean }>(
    { width: collapseAt + 0.01, collapsed: true },
    element,
  );
  const name = label ?? t("Filters");
  return (
    <div
      role="group"
      aria-label={
        props["aria-labelledby"]
          ? undefined
          : typeof name === "string"
            ? name
            : t("Filters")
      }
      {...props}
      ref={attach}
      className={`${styles.bar} ${className}`}
      data-collapsed={collapsed || undefined}
    >
      {filled(search) && <div className={styles.search}>{search}</div>}
      {collapsed && filled(actions) && (
        <div className={styles.actions}>{actions}</div>
      )}
      {collapsed && (
        <Button
          variant="outline"
          // As high as the field beside it, or as the buttons without one.
          size={filled(search) || !filled(actions) ? "large" : "default"}
          className={styles.toggle}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {name}
          {active > 0 && (
            <span className={styles.count}>
              {active.toLocaleString(locale)}
            </span>
          )}
          <ChevronRightIcon
            className={styles.arrow}
            data-open={open || undefined}
          />
        </Button>
      )}
      {/* They stay in the document, so that a value nobody controls is not lost. */}
      <div id={id} className={styles.filters} hidden={collapsed && !open}>
        {children}
      </div>
      {!collapsed && filled(actions) && (
        <div className={styles.actions}>{actions}</div>
      )}
    </div>
  );
}
