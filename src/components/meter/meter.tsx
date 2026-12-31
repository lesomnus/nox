import {
  useId,
  type ComponentPropsWithRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useUI } from "../../providers/ui-provider";
import {
  pressable,
  PressTarget,
  type PressTargetProps,
} from "../press-target/press-target";
import { filled, toneClass, type Tone } from "../tone/tone";
import styles from "./meter.module.css";

const share = (value: number, max: number) =>
  max > 0 && Number.isFinite(value) ? Math.min(1, Math.max(0, value / max)) : 0;

function Bar({ value, tone }: { value: number; tone: Tone }) {
  return (
    <span
      className={`${styles.bar} ${toneClass(tone)}`}
      data-empty={value === 0 || undefined}
      aria-hidden="true"
    >
      <span
        className={styles.fill}
        style={{ "--nox-share": value } as CSSProperties}
      />
    </span>
  );
}

export type MeterProps = Omit<ComponentPropsWithRef<"div">, "children"> & {
  /** What is measured. */
  label: ReactNode;
  value: number;
  /** What a full bar means, such as the size of the storage. */
  max?: number;
  /** The value as text, such as "82 of 100 GB". The number without it. */
  valueText?: string;
  /** Whether the value is good or bad. */
  tone?: Tone;
  /** Help below the bar. */
  description?: ReactNode;
};

/** How much of a known amount there is. For something on its way use Progress. */
export function Meter({
  label,
  value,
  max = 100,
  valueText,
  tone = "neutral",
  description,
  className = "",
  ...props
}: MeterProps) {
  const { locale } = useUI();
  const id = useId();
  const text = valueText ?? value.toLocaleString(locale);
  const described = filled(description);
  return (
    <div
      role="meter"
      aria-labelledby={props["aria-label"] ? undefined : `${id}-label`}
      aria-describedby={described ? `${id}-description` : undefined}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(max, Math.max(0, value))}
      aria-valuetext={text}
      {...props}
      className={`${styles.meter} ${className}`}
    >
      <span className={styles.line}>
        <span id={`${id}-label`}>{label}</span>
        <span className={styles.value}>{text}</span>
      </span>
      <Bar value={share(value, max)} tone={tone} />
      {described && (
        <span id={`${id}-description`} className={styles.description}>
          {description}
        </span>
      )}
    </div>
  );
}

export type BarListItem = Omit<PressTargetProps, "disabled"> & {
  label: ReactNode;
  value: number;
  /** The value as it is written. The number in the language of the UIProvider without it. */
  valueText?: ReactNode;
  tone?: Tone;
  /** Needed if labels can be the same. */
  key?: string;
};

export type BarListProps = Omit<ComponentPropsWithRef<"ul">, "children"> & {
  /** The rows in their order. */
  items: readonly BarListItem[];
  /** What a full bar means. The greatest value without it. */
  max?: number;
};

/** Amounts of the same kind next to each other, such as records per type. */
export function BarList({
  items,
  max,
  className = "",
  ...props
}: BarListProps) {
  const { locale } = useUI();
  const most = max ?? Math.max(0, ...items.map((item) => item.value));
  return (
    // Without a marker, Safari takes the meaning of a list away.
    <ul role="list" {...props} className={`${styles.list} ${className}`}>
      {items.map((item, index) => {
        const { label, value, valueText, tone = "neutral", key } = item;
        return (
          <li
            key={key ?? (typeof label === "string" ? label : index)}
            className={styles.row}
            data-press={pressable(item) || undefined}
          >
            <span
              className={styles.label}
              title={typeof label === "string" ? label : undefined}
            >
              <PressTarget
                href={item.href}
                target={item.target}
                rel={item.rel}
                onClick={item.onClick}
              >
                {label}
              </PressTarget>
            </span>
            <Bar value={share(value, most)} tone={tone} />
            <span className={styles.value}>
              {valueText ?? value.toLocaleString(locale)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
