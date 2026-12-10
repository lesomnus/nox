import type { ComponentPropsWithRef, CSSProperties, ReactNode } from "react";
import { Button, type ButtonProps } from "../button/button";
import { ScrollArea, type ScrollAreaProps } from "../scroll-area/scroll-area";
import styles from "./section-layout.module.css";

export type SectionLayoutProps = ComponentPropsWithRef<"div"> & {
  /** Bound the column while letting it shrink to the available width. */
  maxWidth?: CSSProperties["maxWidth"];
  align?: "start" | "center";
};
export type SectionGroupProps = ComponentPropsWithRef<"div">;
export type SectionSurfaceProps = ComponentPropsWithRef<"section"> & {
  as?: "section";
};
export type SectionButtonProps = Omit<ButtonProps, "variant"> & {
  as: "button";
};
export type SectionProps = SectionSurfaceProps | SectionButtonProps;
export type SectionHeadingProps = Omit<
  ComponentPropsWithRef<"header">,
  "title" | "children"
> & {
  title: ReactNode;
  titleId?: string;
  titleAs?: "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
  actions?: ReactNode;
};

/** A bounded column with generous space between independent groups. */
export function SectionLayout({
  maxWidth,
  align = "center",
  className = "",
  style,
  ...props
}: SectionLayoutProps) {
  return (
    <div
      {...props}
      className={`${styles.layout} ${className}`}
      data-section-layout="layout"
      data-align={align}
      style={
        {
          "--section-layout-max-width":
            typeof maxWidth === "number" ? `${maxWidth}px` : maxWidth,
          ...style,
        } as CSSProperties
      }
    />
  );
}

/** Related sections share small gaps and a rounded outer silhouette. */
export function SectionGroup({ className = "", ...props }: SectionGroupProps) {
  return (
    <div
      {...props}
      className={`${styles.group} ${className}`}
      data-section-layout="group"
    />
  );
}

/** A semantic, borderless surface whose content and accessible name belong to the host. */
export function Section(props: SectionProps) {
  if (props.as === "button") {
    const { as, className = "", type = "button", ...button } = props;
    return (
      <Button
        {...button}
        type={type}
        className={`${styles.section} ${styles.action} ${className}`}
        data-section-layout="section"
        data-section-action={as}
      />
    );
  }
  const { as: Element = "section", className = "", ...surface } = props;
  return (
    <Element
      {...surface}
      className={`${styles.section} ${className}`}
      data-section-layout="section"
    />
  );
}

/** Fills the body of a height-constrained Section while its heading stays in place. */
export function SectionScrollArea({
  className = "",
  ...props
}: ScrollAreaProps) {
  return <ScrollArea {...props} className={`${styles.scroll} ${className}`} />;
}

/** A title and optional actions with matching edge insets in a Section or TableSection. */
export function SectionHeading({
  title,
  titleId,
  titleAs: Title = "h2",
  actions,
  className = "",
  ...props
}: SectionHeadingProps) {
  return (
    <header {...props} className={`${styles.heading} ${className}`}>
      <Title id={titleId} className={styles.title}>
        {title}
      </Title>
      {actions && <div className={styles.headingActions}>{actions}</div>}
    </header>
  );
}
