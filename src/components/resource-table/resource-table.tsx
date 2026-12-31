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
import { NarrowTableContext } from "../table/narrow-context";
import { Alert } from "../alert/alert";
import { readQuery, type QueryState } from "../query-state";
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
   * What becomes of the column in the narrow layout, see collapseAt. The first
   * line of a row has the primary cells, the lines below it the secondary ones.
   * Without a value the first column is primary and the others are secondary.
   */
  narrow?: "primary" | "secondary" | "hidden";
};

/** The numbers of the columns with a role, for the selectors in the style sheet. */
const numbers = (
  columns: readonly ResourceColumn[],
  role: ResourceColumn["narrow"],
) =>
  columns
    .flatMap((column, index) =>
      (column.narrow ?? (index ? "secondary" : "primary")) === role
        ? index + 1
        : [],
    )
    .join(" ");

/** What each primary cell takes of the first line. The style sheet reads it by number. */
const shares = (columns: readonly ResourceColumn[]) =>
  Object.fromEntries(
    columns.map(({ grow, width }, index) => [
      `--nox-column-${index + 1}`,
      grow || columns.length === 1 ? "1 1 0px" : `0 1 ${width}px`,
    ]),
  );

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
    /** Native TableRow elements. Keep control of selection and row actions. */
    children?: ReactNode;
  };

export function ResourceTable({
  label,
  columns,
  collapseAt,
  fillHeight = true,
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
  const minimum = columns.reduce((sum, column) => sum + column.width, 0);
  const flexible = columns.filter((c) => c.grow).length;
  return (
    <NarrowTableContext.Provider value={narrow}>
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
            data-secondary={narrow ? numbers(columns, "secondary") : undefined}
            data-hidden={narrow ? numbers(columns, "hidden") : undefined}
            style={
              narrow
                ? shares(columns)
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
                {columns.map((c) => (
                  <TableHead key={c.key}>{c.header}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {children}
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
    </NarrowTableContext.Provider>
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
