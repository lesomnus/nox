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
import { Alert } from "../alert/alert";
import { readQuery, type QueryState } from "../query-state";
import { ChevronRightIcon } from "../../icons";
import { RowDetailsContext } from "../table/row-details";
import { useNarrowCells } from "./use-narrow-cells";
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
  /** Its header is a button that sorts, for `sort` of the table. */
  sortable?: boolean;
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
          className={narrow ? styles.narrow : undefined}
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
                    {c.sortable && onSortChange ? (
                      <button
                        type="button"
                        className={styles.sort}
                        data-nox-focus-ring=""
                        data-nox-sort-by=""
                        data-direction={direction || undefined}
                        onClick={() =>
                          onSortChange({
                            key: c.key,
                            direction:
                              direction === "ascending"
                                ? "descending"
                                : "ascending",
                          })
                        }
                      >
                        {c.header}
                        <ChevronRightIcon aria-hidden="true" />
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
                  <div className={styles.sortBy}>
                    <select
                      aria-label={t("Sort by")}
                      value={sort?.key ?? ""}
                      onChange={(event) =>
                        onSortChange!({
                          key: event.target.value,
                          direction: sort?.direction ?? "ascending",
                        })
                      }
                    >
                      {!sort && <option value="">{t("Sort by")}</option>}
                      {sortable.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label ??
                            (typeof c.header === "string" ? c.header : c.key)}
                        </option>
                      ))}
                    </select>
                    {sort && (
                      <Button
                        iconOnly
                        data-row-aware="false"
                        data-direction={sort.direction}
                        aria-label={t(
                          sort.direction === "ascending"
                            ? "Ascending"
                            : "Descending",
                        )}
                        onClick={() =>
                          onSortChange!({
                            key: sort.key,
                            direction:
                              sort.direction === "ascending"
                                ? "descending"
                                : "ascending",
                          })
                        }
                      >
                        <ChevronRightIcon aria-hidden="true" />
                      </Button>
                    )}
                  </div>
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
