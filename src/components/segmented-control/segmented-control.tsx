import styles from "./segmented-control.module.css";
import {
  useId,
  type ComponentPropsWithRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { ValueOption } from "../value-menu/value-menu";

// Native radios provide arrow-key navigation; equal grid cells keep the
// sliding selection indicator independent of text length.
export type SegmentedControlProps = Omit<
  ComponentPropsWithRef<"div">,
  "role" | "onChange" | "children"
> & {
  label: string;
  value: string;
  options: (ValueOption & {
    /** Rich visible label; the text label still names the radio and tooltip. */
    display?: ReactNode;
  })[];
  disabled?: boolean;
  /** Compact controls fit a 24px toolbar row. */
  size?: "default" | "compact" | "inline";
  /** Show option icons while retaining their labels for accessibility/tooltips. */
  iconOnly?: boolean;
  onChange: (value: string) => void;
};

export function SegmentedControl({
  label,
  value,
  options,
  disabled,
  size = "default",
  iconOnly = false,
  onChange,
  className = "",
  style,
  ...props
}: SegmentedControlProps) {
  const name = useId();
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  return (
    <div
      {...props}
      className={`${styles.segmented_control} segmented-control ${className}`}
      role="radiogroup"
      aria-label={label}
      data-value={value}
      data-size={size}
      style={
        {
          "--segment-count": options.length,
          "--segment-index": index,
          ...style,
        } as CSSProperties
      }
    >
      <span className="segment-indicator" aria-hidden="true" />
      {options.map((option) => (
        <label
          key={option.value}
          className="segment"
          data-nox-focus-ring="inset"
          data-nox-focus-group=""
          data-muted={!!option.muted}
          title={option.label}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            aria-label={option.label}
            disabled={disabled || option.disabled}
            onChange={() => onChange(option.value)}
          />
          <span>
            {option.icon && (
              <span className={styles.icon} aria-hidden="true">
                {option.icon}
              </span>
            )}
            {(!iconOnly || !option.icon) && (option.display ?? option.label)}
          </span>
        </label>
      ))}
    </div>
  );
}
