import type { ComponentProps, ReactNode } from "react";
import { ScrollArea } from "../scroll-area/scroll-area";
import styles from "./resource-page.module.css";

export type ResourcePageProps = ComponentProps<"main"> & {
  toolbar?: ReactNode;
};

function Frame({
  toolbar,
  children,
  className = "",
  ...props
}: ResourcePageProps) {
  return (
    <div className={styles.frame}>
      {toolbar}
      <main {...props} className={`${styles.body} ${className}`}>
        {children}
      </main>
    </div>
  );
}

/** The table owns scrolling. A single list surface runs to the page edge. */
export function ListPage(props: ResourcePageProps) {
  return <Frame {...props} data-list-page="" />;
}

/** Scroll the entire detail, including the space after its final section. */
export function DetailPage({
  children,
  scrollbarLabel,
  ...props
}: ResourcePageProps & { scrollbarLabel?: string }) {
  return (
    <Frame {...props}>
      <ScrollArea className={styles.details} scrollbarLabel={scrollbarLabel}>
        <div className={styles.sections}>{children}</div>
      </ScrollArea>
    </Frame>
  );
}
