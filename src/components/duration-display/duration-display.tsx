import { useUI } from "../../providers/ui-provider";
import numeric from "../compact-number/compact-number.module.css";
import styles from "./duration-display.module.css";
import {
  AnimatedText,
  type TextMotionOptions,
} from "../animated-text/animated-text";

/** Fixed nine-cell day/hour/minute display; ++d means more than 99 days. */
export function formatDurationParts(
  durationMs: number | undefined,
  rounding: "floor" | "ceil" = "floor",
) {
  if (durationMs === undefined || !Number.isFinite(durationMs))
    return ["--", "--", "--"];
  const minutes = Math[rounding](Math.max(0, durationMs) / 60_000);
  if (minutes >= 100 * 1440) return ["++", "--", "--"];
  return [
    Math.floor(minutes / 1440),
    Math.floor(minutes / 60) % 24,
    minutes % 60,
  ].map(String);
}

export type DurationDisplayProps = TextMotionOptions & {
  durationMs?: number;
  rounding?: "floor" | "ceil";
  label?: string;
  /** The letters after days, hours and minutes, one character each. */
  units?: readonly [string, string, string];
};
const english = ["d", "h", "m"] as const;

export function DurationDisplay({
  durationMs,
  rounding = "floor",
  label,
  units = english,
  motion = "none",
  ...motionOptions
}: DurationDisplayProps) {
  const parts = formatDurationParts(durationMs, rounding);
  const { t } = useUI();
  const firstSignificantUnit = parts.findIndex(
    (part, index) => part !== "0" || index === parts.length - 1,
  );
  return (
    <span
      className={styles.duration}
      data-unavailable={
        durationMs === undefined || !Number.isFinite(durationMs) || undefined
      }
      role="img"
      aria-label={
        label ??
        (durationMs === undefined || !Number.isFinite(durationMs)
          ? t("Duration unavailable")
          : t("{count} milliseconds", { count: Math.max(0, durationMs) }))
      }
    >
      {parts.map((digits, index) => (
        <span
          key={index}
          className={
            index < firstSignificantUnit ? styles.leadingUnit : undefined
          }
          aria-hidden="true"
        >
          {motion !== "none" ? (
            <AnimatedText
              {...motionOptions}
              motion={motion}
              aria-hidden="true"
              value={`${digits.padStart(2, "0")}${units[index]}`}
              initialValue={`--${units[index]}`}
              placeholderColor="var(--ui-text-separator)"
              comparisonValue={durationMs}
              characterClassName={(_character, position) =>
                index < firstSignificantUnit
                  ? numeric.leading
                  : position === 2
                    ? numeric.unit
                    : position < 2 - digits.length
                      ? numeric.leading
                      : undefined
              }
            />
          ) : (
            <>
              <span className={numeric.leading}>
                {"0".repeat(2 - digits.length)}
              </span>
              <span>{digits}</span>
              <span className={numeric.unit}>{units[index]}</span>
            </>
          )}
        </span>
      ))}
    </span>
  );
}
