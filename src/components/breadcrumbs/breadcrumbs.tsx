import type {
  AnchorHTMLAttributes,
  ComponentPropsWithRef,
  ReactNode,
} from "react";
import { ChevronRightIcon } from "../../icons";
import { useUI } from "../../providers/ui-provider";
import styles from "./breadcrumbs.module.css";

/** The pages above this one, from the outermost. The children are Breadcrumb elements. */
export function Breadcrumbs({
  className = "",
  children,
  ...props
}: ComponentPropsWithRef<"nav">) {
  const { t } = useUI();
  return (
    <nav
      aria-label={props["aria-labelledby"] ? undefined : t("Breadcrumb")}
      {...props}
      className={`${styles.breadcrumbs} ${className}`}
    >
      {/* Without a marker, Safari takes the meaning of a list away. */}
      <ol role="list">{children}</ol>
    </nav>
  );
}

export type BreadcrumbProps = Omit<ComponentPropsWithRef<"li">, "onClick"> &
  Pick<
    AnchorHTMLAttributes<HTMLAnchorElement>,
    "href" | "target" | "rel" | "onClick"
  > & {
    children?: ReactNode;
  };

/** One page of Breadcrumbs. Without `href` it is the page that is open. */
export function Breadcrumb({
  href,
  target,
  rel,
  onClick,
  className = "",
  children,
  ...props
}: BreadcrumbProps) {
  return (
    <li {...props} className={`${styles.item} ${className}`}>
      {href === undefined ? (
        <span aria-current="page">{children}</span>
      ) : (
        <a {...{ href, target, rel, onClick }} data-nox-focus-ring="">
          {children}
        </a>
      )}
      <ChevronRightIcon size={12} className={styles.separator} />
    </li>
  );
}
