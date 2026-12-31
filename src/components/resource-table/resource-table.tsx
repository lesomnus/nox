import {
  Children,
  useEffect,
  useRef,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";
import { useBelow, useMergedRef } from "../../primitives/use-below";
import { useUI } from "../../providers/ui-provider";
import type { TableLinkButtonProps } from "../link-button/link-button";
import { LinkButtonBase } from "../link-button/link-button-base";
import { Button } from "../button/button";
import { Skeleton } from "../skeleton/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScrollArea,
  TableSection,
} from "../table/table";
import { ValueMenu } from "../value-menu/value-menu";
import { Alert } from "../alert/alert";
import { readQuery, type QueryState } from "../query-state";
import { RowDetailsContext } from "../table/row-details";
import { columnLabel, useNarrowCells } from "./use-narrow-cells";
import styles from "./resource-table.module.css";

export type ResourceLinkProps = Omit<
  TableLinkButtonProps,
  "variant" | "href"
> & {
  /** Without it, and with `onClick`, it is a button, such as one that opens a dialog. */
  href?: string;
  direction?: "right" | "up-right";
};

export function ResourceLink({
  direction = "right",
  detail,
  children,
  ...props
}: ResourceLinkProps) {
  return (
    <LinkButtonBase
      {...props}
      variant="table"
      arrow={direction}
      button={props.href === undefined && props.onClick !== undefined}
      detail={
        detail == null ? undefined : (
          <span className={styles.subtitle}>{detail}</span>
        )
      }
    >
      {children}
    </LinkButtonBase>
  );
}

export type ResourceColumn = {
  key: string;
  header: ReactNode;
  /** Pixel width, or minimum width for a flexible column. */
  width: number;
  grow?: boolean;
  /**
   * What becomes of the column in the narrow layout, see collapseAt. The primary
   * cells are the first line of a row: the one that grows is the title, those before
   * it lead and those after it are at the end. The secondary ones are below the title
   * with a dot between them. The details are shown by a button in the row, each with the
   * name of its column. Without a value the first column is primary and the others
   * are secondary.
   */
  narrow?: "primary" | "secondary" | "details" | "hidden";
  /**
   * The name of a secondary value, before it. `true` takes `label` or `header`, and a
   * text another name. Details have theirs without it.
   */
  narrowLabel?: boolean | string;
  /**
   * What says nothing in the narrow layout and is left out, such as "0". A cell without
   * a text, or with only a dash, always is.
   */
  narrowEmpty?: string | readonly string[];
  /** Of the header and the cells. `"end"` is for figures, whose digits are equally wide then. */
  align?: "start" | "center" | "end";
  /** Its header is a button that sorts, for `sort` of the table. */
  sortable?: boolean;
  /** The first press gives the largest or the latest, such as for a date. */
  sortDescendingFirst?: boolean;
  /** The header as a text, for the narrow layout, if the header is none. */
  label?: string;
};

export type ResourceSort = {
  /** The `key` of the column. */
  key: string;
  direction: "ascending" | "descending";
};

type TableStatus = {
  /** What reads the rows, `{ data, error, refetch }`, in place of `pending`, `error` and `onRetry`. */
  query?: QueryState;
  pending?: boolean;
  empty?: ReactNode;
  error?: ReactNode;
  onRetry?: () => void;
  onMore?: () => void;
};
export type ResourceTableProps = Omit<
  ComponentPropsWithRef<"section">,
  keyof TableStatus | "children"
> &
  TableStatus & {
    label: string;
    columns: readonly ResourceColumn[];
    /**
     * Rows become list items while the table is this wide in CSS pixels or
     * narrower. Without it the table scrolls sideways.
     */
    collapseAt?: number;
    /**
     * Without it the table is as high as its rows and scrolls only sideways, for
     * a page that scrolls itself. The header is not sticky then.
     */
    fillHeight?: boolean;
    /** `"compact"` has smaller text, for many columns of figures. */
    density?: "default" | "compact";
    /** What the rows are sorted by. The app sorts them. */
    sort?: ResourceSort;
    /** Called by the header of a `sortable` column, and by a menu in the narrow layout. */
    onSortChange?: (sort: ResourceSort) => void;
    /** Native TableRow elements. Keep control of selection and row actions. */
    children?: ReactNode;
  };

export function ResourceTable({
  label,
  columns,
  collapseAt,
  fillHeight = true,
  density,
  sort,
  onSortChange,
  children,
  query,
  pending: waiting,
  empty,
  error: failure,
  onRetry: retry,
  onMore,
  ref,
  ...props
}: ResourceTableProps) {
  const { pending, error, onRetry } = readQuery(query, {
    pending: waiting,
    error: failure,
    onRetry: retry,
  });
  const [section, attach] = useMergedRef(ref);
  const { narrow = false } = useBelow<{ narrow: boolean }>(
    collapseAt === undefined
      ? undefined
      : { width: collapseAt + 0.01, narrow: true },
    section,
  );
  useNarrowCells(section, narrow, columns);
  const { t } = useUI();
  const expandable = narrow && columns.some((c) => c.narrow === "details");
  const sortable = onSortChange ? columns.filter((c) => c.sortable) : [];
  const minimum = columns.reduce((sum, column) => sum + column.width, 0);
  const flexible = columns.filter((c) => c.grow).length;
  return (
    <TableSection
      {...props}
      ref={attach}
      fillHeight={fillHeight}
      aria-label={label}
    >
      <TableScrollArea
        scrollbarLabel={label}
        className={styles.scroll}
        style={fillHeight ? undefined : { height: "auto" }}
      >
        <Table
          stickyHeader={fillHeight}
          aria-label={label}
          aria-busy={pending}
          className={`${styles.table} ${narrow ? styles.narrow : ""}`}
          density={density}
          style={
            narrow
              ? undefined
              : {
                  tableLayout: "fixed",
                  minWidth: minimum,
                  width: flexible ? "100%" : minimum,
                }
          }
        >
          <colgroup>
            {columns.map((c) => (
              <col
                key={c.key}
                style={{
                  width: c.grow
                    ? `calc(${c.width}px + (100% - ${minimum}px) / ${flexible})`
                    : c.width,
                }}
              />
            ))}
          </colgroup>
          <TableHeader>
            <TableRow>
              {columns.map((c) => {
                const direction = sort?.key === c.key && sort.direction;
                return (
                  <TableHead key={c.key} aria-sort={direction || undefined}>
                    {/* The narrow layout has one control for all of them. */}
                    {c.sortable && onSortChange && !narrow ? (
                      <button
                        type="button"
                        className={styles.sort}
                        data-nox-focus-ring=""
                        data-direction={direction || undefined}
                        onClick={() => onSortChange(turned(c, sort))}
                      >
                        {c.header}
                        {sortArrow}
                      </button>
                    ) : (
                      c.header
                    )}
                  </TableHead>
                );
              })}
              {expandable && <TableHead aria-label={t("Show details")} />}
              {narrow && sortable.length > 0 && (
                <TableHead data-nox-sort="">
                  <SortBy
                    columns={sortable}
                    sort={sort}
                    onSortChange={onSortChange!}
                  />
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            <RowDetailsContext.Provider value={expandable}>
              {children}
            </RowDetailsContext.Provider>
            <ResourceTableStatus
              colSpan={columns.length}
              pending={pending}
              empty={Children.toArray(children).length ? undefined : empty}
              error={error}
              onRetry={onRetry}
              onMore={onMore}
            />
          </TableBody>
        </Table>
      </TableScrollArea>
    </TableSection>
  );
}

/** Up. Not a chevron, which would look as if it opened a menu. */
const sortArrow = (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M12 19V5M6 11l6-6 6 6" />
  </svg>
);
const first = (column: ResourceColumn): ResourceSort => ({
  key: column.key,
  direction: column.sortDescendingFirst ? "descending" : "ascending",
});
/** What a press on the header of a column asks for. */
const turned = (column: ResourceColumn, sort?: ResourceSort): ResourceSort =>
  sort?.key === column.key
    ? {
        key: column.key,
        direction: sort.direction === "ascending" ? "descending" : "ascending",
      }
    : first(column);

/** The headers that sort, for a layout without headers. */
function SortBy({
  columns,
  sort,
  onSortChange,
}: {
  columns: ResourceColumn[];
  sort?: ResourceSort;
  onSortChange: (sort: ResourceSort) => void;
}) {
  const { t } = useUI();
  const current = columns.find((column) => column.key === sort?.key);
  const direction =
    current && t(sort!.direction === "ascending" ? "Ascending" : "Descending");
  const arrow = (
    <span className={styles.direction} data-direction={sort?.direction}>
      {sortArrow}
    </span>
  );
  const nameOf = (column: ResourceColumn) => columnLabel(column) || column.key;
  if (columns.length === 1) {
    const [column] = columns as [ResourceColumn];
    return (
      <Button
        size="compact"
        data-row-aware="false"
        aria-label={[nameOf(column), direction].filter(Boolean).join(", ")}
        onClick={() => onSortChange(turned(column, sort))}
      >
        {nameOf(column)}
        {current && arrow}
      </Button>
    );
  }
  return (
    <div className={styles.sortBy}>
      <ValueMenu
        label={t("Sort by")}
        value={current?.key ?? ""}
        display={current ? undefined : t("Sort by")}
        options={columns.map((column) => ({
          value: column.key,
          label: nameOf(column),
        }))}
        choose={(key) => {
          const column = columns.find((column) => column.key === key);
          if (column && column !== current) onSortChange(first(column));
        }}
      />
      {current && (
        <Button
          iconOnly
          size="compact"
          data-row-aware="false"
          aria-label={direction}
          onClick={() => onSortChange(turned(current, sort))}
        >
          {arrow}
        </Button>
      )}
    </div>
  );
}

/** Also usable at the end of an independently fetched page of rows. */
export function ResourceTableStatus({
  colSpan,
  query,
  empty,
  onMore,
  ...given
}: TableStatus & {
  colSpan: number;
}) {
  const { pending, error, onRetry } = readQuery(query, given);
  const { t } = useUI();
  if (pending)
    return (
      <>
        {Array.from({ length: 4 }, (_, i) => (
          <TableRow key={i} aria-hidden="true" data-skeleton-row="">
            {Array.from({ length: colSpan }, (_, j) => (
              <TableCell key={j}>
                <Skeleton animated={false} width="65%" />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </>
    );
  const message =
    error != null ? (
      <Alert
        tone="danger"
        actions={onRetry && <Button onClick={onRetry}>{t("Retry")}</Button>}
      >
        {error}
      </Alert>
    ) : onMore ? (
      <NextPage onMore={onMore} />
    ) : (
      empty
    );
  return message == null ? null : (
    <TableRow data-status-row="">
      <TableCell colSpan={colSpan}>
        <div className={error != null ? styles.error : styles.notice}>
          {message}
        </div>
      </TableCell>
    </TableRow>
  );
}

function NextPage({ onMore }: { onMore: () => void }) {
  const { t } = useUI();
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!button.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          observer.disconnect();
          onMore();
        }
      },
      {
        root: button.current.closest('[data-scroll-area="viewport"]'),
        rootMargin: "0px 0px 160px",
      },
    );
    observer.observe(button.current);
    return () => observer.disconnect();
  }, [onMore]);
  return (
    <Button ref={button} onClick={onMore}>
      {t("Load more")}
    </Button>
  );
}
