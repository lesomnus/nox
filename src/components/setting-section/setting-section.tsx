import { useId, type ComponentPropsWithRef, type ReactNode } from "react";
import { useBelow, useMergedRef } from "../../primitives/use-below";
import { filled } from "../tone/tone";
import styles from "./setting-section.module.css";

export type SettingSectionProps = Omit<
  ComponentPropsWithRef<"div">,
  "title"
> & {
  /** Names the group. */
  title: ReactNode;
  /** The level in the outline of the page. It does not change the look. */
  titleAs?: "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
  /** What the settings are about, in a sentence or two. */
  description?: ReactNode;
  /** The fields, on a card. */
  children?: ReactNode;
  /** The card goes below the title at or below this width of the section, in CSS pixels. */
  collapseAt?: number;
};

/** One subject of a settings page: what it is about, and beside it a card with its fields. */
export function SettingSection({
  title,
  titleAs: Title = "h2",
  description,
  children,
  collapseAt = 640,
  className = "",
  ref,
  ...props
}: SettingSectionProps) {
  const id = useId();
  const named = props["aria-label"] != null || props["aria-labelledby"] != null;
  const described = filled(description);
  const [element, attach] = useMergedRef(ref);
  // `below` is exclusive, and `collapseAt` means the same as in SectionGroup.
  const { collapsed } = useBelow<{ collapsed: boolean }>(
    { width: collapseAt + 0.01, collapsed: true },
    element,
  );
  return (
    <div
      role="group"
      aria-labelledby={named ? undefined : `${id}-title`}
      aria-describedby={described ? `${id}-description` : undefined}
      {...props}
      ref={attach}
      className={`${styles.section} ${className}`}
      data-collapsed={collapsed || undefined}
    >
      <div className={styles.text}>
        <Title id={`${id}-title`} className={styles.title}>
          {title}
        </Title>
        {described && (
          <div id={`${id}-description`} className={styles.description}>
            {description}
          </div>
        )}
      </div>
      <div className={styles.card}>{children}</div>
    </div>
  );
}
