import type { ComponentPropsWithRef, MouseEvent, ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "../../icons";
import { useUI } from "../../providers/ui-provider";
import { Button } from "../button/button";
import styles from "./pagination.module.css";

export type PaginationProps = Omit<
  ComponentPropsWithRef<"nav">,
  "children" | "onChange"
> & {
  /** The page that is shown. The first one is 1, or 0 with `zeroBased`. */
  page: number;
  /** How many there are. Leave it out if nobody knows, and give `hasNext`. */
  pages?: number;
  /** `page` and `onPageChange` count from 0, as many servers do. The texts still say "Page 1". */
  zeroBased?: boolean;
  /** Whether there is another page, for a list without a known end. */
  hasNext?: boolean;
  onPageChange: (page: number) => void;
  /** A button for each page near this one, and for the first and the last. Needs `pages`. */
  numbers?: boolean;
  /** Nothing can be pressed, such as while a page is on its way. */
  disabled?: boolean;
  /** The text of the button for the page before. */
  previousLabel?: ReactNode;
  /** The text of the button for the page after. */
  nextLabel?: ReactNode;
};

/** The first, the last and the ones around `page`, always as many. 0 stands for a gap. */
export function pageNumbers(page: number, pages: number): number[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const from = Math.min(Math.max(page - 1, 3), pages - 4);
  const middle = [from, from + 1, from + 2];
  return [
    1,
    from === 3 ? 2 : 0,
    ...middle,
    from + 2 === pages - 2 ? pages - 1 : 0,
    pages,
  ];
}

/** Goes from one page of a list to another. Shows nothing if there is only one. */
export function Pagination({
  page: shown,
  pages,
  zeroBased = false,
  hasNext,
  onPageChange: change,
  numbers = false,
  disabled = false,
  previousLabel,
  nextLabel,
  className = "",
  ...props
}: PaginationProps) {
  const { t, locale } = useUI();
  const page = zeroBased ? shown + 1 : shown;
  const onPageChange = (to: number) => change(zeroBased ? to - 1 : to);
  const first = page <= 1;
  const last = pages === undefined ? !hasNext : page >= pages;
  if (pages === undefined ? first && last : pages <= 1) return null;
  const listed = numbers && pages !== undefined;
  const count = (value: number) => value.toLocaleString(locale);

  // Not `disabled`, which takes the focus away when somebody arrives at the last page.
  const step = (to: number, blocked: boolean, name: ReactNode) => ({
    className: styles.step,
    "aria-disabled": blocked || disabled || undefined,
    onClick: (event: MouseEvent) => {
      if (blocked || disabled) event.preventDefault();
      else onPageChange(to);
    },
    ...(listed
      ? {
          iconOnly: true,
          "aria-label": typeof name === "string" ? name : undefined,
        }
      : { variant: "outline" as const }),
  });
  const previous = previousLabel ?? t("Previous");
  const next = nextLabel ?? t("Next");
  return (
    <nav
      aria-label={props["aria-labelledby"] ? undefined : t("Pages")}
      {...props}
      className={`${styles.pagination} ${className}`}
    >
      <Button {...step(page - 1, first, previous)}>
        {listed ? <ChevronLeftIcon className={styles.arrow} /> : previous}
      </Button>
      {listed ? (
        pageNumbers(page, pages).map((number, index) =>
          number === 0 ? (
            <span key={`gap-${index}`} className={styles.gap}>
              …
            </span>
          ) : (
            <Button
              key={number}
              className={styles.number}
              aria-label={t("Page {page}", { page: count(number) })}
              aria-current={number === page ? "page" : undefined}
              aria-disabled={disabled || undefined}
              onClick={() => {
                if (!disabled && number !== page) onPageChange(number);
              }}
            >
              {count(number)}
            </Button>
          ),
        )
      ) : (
        <span className={styles.position} role="status">
          <span aria-hidden="true">
            {pages === undefined
              ? count(page)
              : `${count(page)} / ${count(pages)}`}
          </span>
          <span className={styles.spoken}>
            {pages === undefined
              ? t("Page {page}", { page: count(page) })
              : t("Page {page} of {count}", {
                  page: count(page),
                  count: count(pages),
                })}
          </span>
        </span>
      )}
      <Button {...step(page + 1, last, next)}>
        {listed ? <ChevronRightIcon className={styles.arrow} /> : next}
      </Button>
    </nav>
  );
}
