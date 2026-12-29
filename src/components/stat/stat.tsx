import { useId, type ComponentPropsWithRef, type ReactNode } from "react";
import { useUI } from "../../providers/ui-provider";
import { Skeleton } from "../skeleton/skeleton";
import { filled, toneClass, type Tone } from "../tone/tone";
import styles from "./stat.module.css";

export type StatProps = Omit<ComponentPropsWithRef<"div">, "children"> & {
  /** What the number counts. It names the group for screen readers. */
  label: ReactNode;
  /** The number, or an element that formats one, such as CompactNumber. A dash without it. */
  value?: ReactNode;
  /** A smaller unit after the value. */
  unit?: ReactNode;
  /** How much it changed. */
  delta?: ReactNode;
  /** An arrow before the change. It says nothing about good or bad. */
  direction?: "up" | "down";
  /** Whether the change is good or bad, whatever its direction is. */
  tone?: Tone;
  /** Help after the change, such as "since last week", or below the value without one. */
  description?: ReactNode;
  /** An icon or a small chart at the end. */
  trailing?: ReactNode;
  /** Placeholders for the value and the change while the label stays. */
  pending?: boolean;
};

/** One figure with its label. It has no surface: put it into a Card, a Section or a Stack. */
export function Stat({
  label,
  value,
  unit,
  delta,
  direction,
  tone = "neutral",
  description,
  trailing,
  pending = false,
  className = "",
  ...props
}: StatProps) {
  const { t } = useUI();
  const id = useId();
  const named = props["aria-label"] != null || props["aria-labelledby"] != null;
  return (
    <div
      role="group"
      aria-labelledby={named ? undefined : id}
      aria-busy={pending || undefined}
      {...props}
      className={`${styles.stat} ${className}`}
    >
      <div className={styles.text}>
        <div id={id} className={styles.label}>
          {label}
        </div>
        <div className={styles.value}>
          {pending ? (
            <Skeleton width="4em" />
          ) : (
            <>
              {filled(value) ? value : <span className={styles.none}>–</span>}
              {filled(unit) && <span className={styles.unit}>{unit}</span>}
            </>
          )}
        </div>
        {(filled(delta) || filled(description)) && (
          <div className={styles.change}>
            {pending ? (
              <Skeleton width="8em" />
            ) : (
              <>
                {filled(delta) && (
                  <span className={`${styles.delta} ${toneClass(tone)}`}>
                    {direction && (
                      <svg
                        role="img"
                        aria-label={
                          direction === "up" ? t("Increase") : t("Decrease")
                        }
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path
                          d={
                            direction === "up"
                              ? "M8 13V3M4 7l4-4 4 4"
                              : "M8 3v10M4 9l4 4 4-4"
                          }
                        />
                      </svg>
                    )}
                    {delta}
                  </span>
                )}
                {filled(description) && <span>{description}</span>}
              </>
            )}
          </div>
        )}
      </div>
      {filled(trailing) && <div className={styles.trailing}>{trailing}</div>}
    </div>
  );
}
