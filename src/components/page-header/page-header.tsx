import type { ComponentPropsWithRef, ReactNode } from "react";
import { useBelow, useMergedRef } from "../../primitives/use-below";
import { filled } from "../tone/tone";
import styles from "./page-header.module.css";

export type PageHeaderProps = Omit<
  ComponentPropsWithRef<"header">,
  "title" | "children"
> & {
  title: ReactNode;
  /** The level in the outline of the page. It does not change the look. */
  titleAs?: "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
  /** For `aria-labelledby` of the region that the header is about. */
  titleId?: string;
  description?: ReactNode;
  /** Links to the pages above this one, in a line of their own before the title. */
  breadcrumb?: ReactNode;
  /** Before the title, such as a button that goes back. */
  leading?: ReactNode;
  /** Buttons at the end of the row. */
  actions?: ReactNode;
  /** Short facts in a line below, such as an owner, a date or a Badge. */
  metadata?: ReactNode;
  /** Tabs of the page, below everything else. */
  tabs?: ReactNode;
  /** The actions go below the text at or below this width of the header, in CSS pixels. */
  collapseAt?: number;
};

/** The title of a page that scrolls, with what belongs to it. PageToolbar is the bar of an app. */
export function PageHeader({
  title,
  titleAs: Title = "h1",
  titleId,
  description,
  breadcrumb,
  leading,
  actions,
  metadata,
  tabs,
  collapseAt = 480,
  className = "",
  ref,
  ...props
}: PageHeaderProps) {
  const [element, attach] = useMergedRef(ref);
  // `below` is exclusive, and `collapseAt` means the same as in SectionGroup.
  const { collapsed } = useBelow<{ collapsed: boolean }>(
    { width: collapseAt + 0.01, collapsed: true },
    element,
  );
  return (
    <header
      {...props}
      ref={attach}
      className={`${styles.header} ${className}`}
      data-collapsed={collapsed || undefined}
    >
      {filled(breadcrumb) && (
        <div className={styles.breadcrumb}>{breadcrumb}</div>
      )}
      <div className={styles.main}>
        <div className={styles.heading}>
          {filled(leading) && <div className={styles.leading}>{leading}</div>}
          <div className={styles.text}>
            <Title id={titleId} className={styles.title}>
              {title}
            </Title>
            {filled(description) && (
              <div className={styles.description}>{description}</div>
            )}
          </div>
        </div>
        {filled(actions) && <div className={styles.actions}>{actions}</div>}
      </div>
      {filled(metadata) && <div className={styles.metadata}>{metadata}</div>}
      {filled(tabs) && <div className={styles.tabs}>{tabs}</div>}
    </header>
  );
}
