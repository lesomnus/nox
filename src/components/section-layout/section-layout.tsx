import { useRef, useLayoutEffect, useImperativeHandle } from "react";
import type { ComponentPropsWithRef, CSSProperties, ReactNode } from "react";
import { Button, type ButtonProps } from "../button/button";
import { ScrollArea, type ScrollAreaProps } from "../scroll-area/scroll-area";
import styles from "./section-layout.module.css";

export type SectionLayoutProps = ComponentPropsWithRef<"div"> & {
  /** Bound the column while letting it shrink to the available width. */
  maxWidth?: CSSProperties["maxWidth"];
  align?: "start" | "center";
};
export type SectionColumnProps = ComponentPropsWithRef<"div">;
export type SectionGroupProps = SectionColumnProps & {
  /** Equal tracks or a list of fractional tracks, e.g. "2fr 3fr". */
  columns?: number | string;
  /** Stack at or below this group width in CSS pixels. */
  collapseAt?: number;
  /** Reverse the visual order of the stacked items. */
  reverseOnCollapse?: boolean;
};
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

/** One vertical stack within a responsive group. */
export function SectionColumn({
  className = "",
  ...props
}: SectionColumnProps) {
  return (
    <div
      {...props}
      className={`${styles.group} ${className}`}
      data-section-layout="column"
    />
  );
}

function tracks(columns: number | string) {
  if (typeof columns === "number") {
    if (!Number.isSafeInteger(columns) || columns < 1)
      throw new RangeError("Expected a positive column count");
    return { count: columns, template: `repeat(${columns}, minmax(0, 1fr))` };
  }
  const parts = columns.trim().split(/\s+/);
  if (
    !parts.every(
      (part) => /^\d+(?:\.\d+)?fr$/.test(part) && parseFloat(part) > 0,
    )
  )
    throw new RangeError('Expected fractional tracks such as "2fr 3fr"');
  return {
    count: parts.length,
    template: parts.map((part) => `minmax(0, ${part})`).join(" "),
  };
}

/** Related sections share small gaps and a rounded outer silhouette. */
export function SectionGroup({
  columns,
  collapseAt,
  reverseOnCollapse,
  ...props
}: SectionGroupProps) {
  if (columns === undefined) {
    const { className = "", ...rest } = props;
    return (
      <div
        {...rest}
        className={`${styles.group} ${className}`}
        data-section-layout="group"
      />
    );
  }
  return (
    <SectionGrid
      {...props}
      {...tracks(columns)}
      collapseAt={collapseAt}
      reverseOnCollapse={reverseOnCollapse}
    />
  );
}

// Read actual grid items so fragments, conditional children and components
// returning several sections participate without cloning React children.
function SectionGrid({
  count,
  template,
  collapseAt,
  reverseOnCollapse,
  ref,
  className = "",
  style,
  ...props
}: Omit<SectionGroupProps, "columns"> & { count: number; template: string }) {
  const root = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => root.current!, []);
  useLayoutEffect(() => {
    const node = root.current!;
    let collapsed =
      collapseAt !== undefined &&
      node.getBoundingClientRect().width <= collapseAt;
    function layout() {
      const items = Array.from(node.children).filter(
        (el): el is HTMLElement =>
          el instanceof HTMLElement &&
          !el.hidden &&
          getComputedStyle(el).display !== "none",
      );
      const width = collapsed || items.length === 1 ? 1 : count;
      node.toggleAttribute("data-stacked", collapsed);
      node.toggleAttribute("data-single-track", width === 1);
      const reverse = collapsed && reverseOnCollapse;
      items.forEach((item, index) => {
        const i = reverse ? items.length - 1 - index : index;
        const last = items.length - 1;
        const edges = [];
        if (i === 0) edges.push("ss");
        if (i === Math.min(last, width - 1)) edges.push("se");
        if (i === last - (last % width)) edges.push("es");
        if (i === last) edges.push("ee");
        item.dataset.sectionCorners = edges.join(" ");
        if (reverse) item.style.setProperty("--nox-stack-order", String(i));
        else item.style.removeProperty("--nox-stack-order");
      });
    }
    layout();
    const changes = new MutationObserver(layout);
    changes.observe(node, { childList: true });
    const size = new ResizeObserver(([entry]) => {
      const next =
        collapseAt !== undefined && entry.contentRect.width <= collapseAt;
      if (next !== collapsed) {
        collapsed = next;
        layout();
      }
    });
    if (collapseAt !== undefined) size.observe(node);
    return () => {
      size.disconnect();
      changes.disconnect();
    };
  }, [count, collapseAt, reverseOnCollapse]);
  return (
    <div
      {...props}
      ref={root}
      className={`${styles.group} ${styles.grid} ${className}`}
      style={{ ...style, "--nox-section-tracks": template } as CSSProperties}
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
