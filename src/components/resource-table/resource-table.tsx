import {
  useEffect,
  useRef,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";
import {
  LinkButton,
  type TableLinkButtonProps,
} from "../link-button/link-button";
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
import styles from "./resource-table.module.css";

export type ResourceLinkProps = Omit<
  TableLinkButtonProps,
  "variant" | "href"
> & {
  href: string;
  direction?: "right" | "up-right";
};

export function ResourceLink({
  direction = "right",
  trailing,
  detail,
  children,
  ...props
}: ResourceLinkProps) {
  const arrow =
    direction === "right" ? (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M5 12h14m-6-6 6 6-6 6" />
      </svg>
    ) : undefined;
  return (
    <LinkButton
      {...props}
      variant="table"
      trailing={trailing === undefined ? arrow : trailing}
      detail={
        detail == null ? undefined : (
          <span className={styles.subtitle}>{detail}</span>
        )
      }
    >
      <span className={styles.name}>{children}</span>
    </LinkButton>
  );
}

export type ResourceColumn = {
  key: string;
  header: ReactNode;
  /** Pixel width, or minimum width for a flexible column. */
  width: number;
  grow?: boolean;
};

type TableStatus = {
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
    /** Native TableRow elements. Keep control of selection and row actions. */
    children?: ReactNode;
  };

export function ResourceTable({
  label,
  columns,
  children,
  pending,
  empty,
  error,
  onRetry,
  onMore,
  ...props
}: ResourceTableProps) {
  const minimum = columns.reduce((sum, column) => sum + column.width, 0);
  const flexible = columns.filter((c) => c.grow).length;
  return (
    <TableSection {...props} fillHeight aria-label={label}>
      <TableScrollArea scrollbarLabel={label} className={styles.scroll}>
        <Table
          aria-label={label}
          aria-busy={pending}
          style={{
            tableLayout: "fixed",
            minWidth: minimum,
            width: flexible ? "100%" : minimum,
          }}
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
              empty={empty}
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
  pending,
  empty,
  error,
  onRetry,
  onMore,
}: TableStatus & {
  colSpan: number;
}) {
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
      <div role="alert">
        {error}
        {onRetry && <Button onClick={onRetry}>Retry</Button>}
      </div>
    ) : onMore ? (
      <NextPage onMore={onMore} />
    ) : (
      empty
    );
  return message == null ? null : (
    <TableRow>
      <TableCell colSpan={colSpan}>
        <div className={styles.notice}>{message}</div>
      </TableCell>
    </TableRow>
  );
}

function NextPage({ onMore }: { onMore: () => void }) {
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
      Load more
    </Button>
  );
}
