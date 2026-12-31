import {
  useContext,
  useState,
  type ComponentPropsWithRef,
  type MouseEvent,
} from "react";
import { ScrollArea, type ScrollAreaProps } from "../scroll-area/scroll-area";
import {
  Section,
  type SectionSurfaceProps,
} from "../section-layout/section-layout";
import { ChevronRightIcon } from "../../icons";
import { useUI } from "../../providers/ui-provider";
import { Button } from "../button/button";
import { RowDetailsContext } from "./row-details";
import styles from "./table.module.css";

export type TableSectionProps = SectionSurfaceProps & {
  /** Fill a height-constrained slot and let its table viewport scroll. */
  fillHeight?: boolean;
};

export function TableSection({
  fillHeight = false,
  className = "",
  ...props
}: TableSectionProps) {
  return (
    <Section
      {...props}
      className={`${styles.section} ${className}`}
      data-table-section={fillHeight ? "fill" : "auto"}
    />
  );
}

export type TableProps = ComponentPropsWithRef<"table"> & {
  /** Keeps the entire header visible within the nearest scrolling ancestor. */
  stickyHeader?: boolean;
  /** `"compact"` has smaller text, for many columns of figures. */
  density?: "default" | "compact";
};

export function Table({
  stickyHeader = true,
  density = "default",
  className = "",
  ...props
}: TableProps) {
  return (
    <table
      {...props}
      className={`${styles.table} ${className}`}
      data-sticky-header={stickyHeader || undefined}
      data-density={density === "compact" ? density : undefined}
    />
  );
}

export type TableHeaderProps = ComponentPropsWithRef<"thead">;
export function TableHeader({ className = "", ...props }: TableHeaderProps) {
  return <thead {...props} className={`${styles.header} ${className}`} />;
}

export type TableBodyProps = ComponentPropsWithRef<"tbody">;
export function TableBody({ className = "", ...props }: TableBodyProps) {
  return <tbody {...props} className={`${styles.body} ${className}`} />;
}

export type TableFooterProps = ComponentPropsWithRef<"tfoot">;
export function TableFooter({ className = "", ...props }: TableFooterProps) {
  return <tfoot {...props} className={`${styles.footer} ${className}`} />;
}

export type TableRowProps = ComponentPropsWithRef<"tr"> & {
  /** Visual selection only. The caller owns selection and its controls. */
  selected?: boolean;
};

const controls =
  'a[href], button, input, select, textarea, label, summary, [role="button"], [role="checkbox"], [role="menuitem"], [contenteditable="true"]';
/** A press on a control in the row, or in a dialog that it opened, is not one on the row. */
const isOwnPress = (event: MouseEvent<HTMLElement>) => {
  const row = event.currentTarget;
  const target = event.target as Element;
  const control = target.closest?.(controls);
  return row.contains(target) && !(control && row.contains(control));
};

export function TableRow({
  selected,
  onClick,
  className = "",
  children,
  ...props
}: TableRowProps) {
  const expandable = useContext(RowDetailsContext);
  const [open, setOpen] = useState(false);
  return (
    <tr
      aria-selected={selected}
      {...props}
      onClick={
        onClick &&
        ((event) => {
          if (isOwnPress(event)) onClick(event);
        })
      }
      className={`${styles.row} ${className}`}
      data-table-row=""
      data-selected={selected || undefined}
      data-nox-open={(expandable && open) || undefined}
    >
      {children}
      {expandable && <RowToggle open={open} onToggle={() => setOpen(!open)} />}
    </tr>
  );
}

function RowToggle({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
}) {
  const { t } = useUI();
  return (
    <td className={styles.cell} data-nox-toggle="">
      <Button
        iconOnly
        size="compact"
        aria-label={t(open ? "Hide details" : "Show details")}
        aria-expanded={open}
        onClick={onToggle}
      >
        <ChevronRightIcon aria-hidden="true" />
      </Button>
    </td>
  );
}

export type TableHeadProps = ComponentPropsWithRef<"th">;
export function TableHead({
  scope = "col",
  className = "",
  ...props
}: TableHeadProps) {
  return (
    <th {...props} scope={scope} className={`${styles.head} ${className}`} />
  );
}

export type TableCellProps = ComponentPropsWithRef<"td">;
export function TableCell({ className = "", ...props }: TableCellProps) {
  return <td {...props} className={`${styles.cell} ${className}`} />;
}

export type TableCaptionProps = ComponentPropsWithRef<"caption">;
export function TableCaption({ className = "", ...props }: TableCaptionProps) {
  return <caption {...props} className={`${styles.caption} ${className}`} />;
}

export type TableScrollAreaProps = ScrollAreaProps;
/** Optional bounded scrolling, using the same scrollbar as ScrollArea. */
export function TableScrollArea({
  className = "",
  classNames = {},
  ...props
}: TableScrollAreaProps) {
  return (
    <ScrollArea
      horizontalScrollbar
      {...props}
      className={`${styles.scroll} ${className}`}
      classNames={{
        ...classNames,
        topFade: `${styles.topFade} ${classNames.topFade ?? ""}`,
      }}
    />
  );
}
