export type RelativeTimeFormatOptions = {
  /** Use locale-aware narrow units, e.g. "5m ago" / "in 2h" in English. */
  compact?: boolean;
};

export function formatRelativeDateTime(
  date: Date,
  locale: string,
  now = Date.now(),
  { compact = false }: RelativeTimeFormatOptions = {},
) {
  const elapsed = date.getTime() - now;
  const format = new Intl.RelativeTimeFormat(locale, {
    numeric: compact ? "always" : "auto",
    style: compact ? "narrow" : "long",
  });
  const units = [
    [365 * 86400000, "year"],
    [30 * 86400000, "month"],
    [7 * 86400000, "week"],
    [86400000, "day"],
    [3600000, "hour"],
    [60000, "minute"],
  ] as const;
  for (const [duration, unit] of units) {
    if (Math.abs(elapsed) >= duration)
      return format.format(Math.trunc(elapsed / duration), unit);
  }
  return new Intl.RelativeTimeFormat(locale, {
    numeric: "auto",
    style: compact ? "narrow" : "long",
  }).format(0, "second");
}

const pad = (value: number, length = 2) => String(value).padStart(length, "0");
// Making a formatter is slow, and a table has a date in every row.
const clocks = new Map<string, Intl.DateTimeFormat>();

/** The fields that a clock in the zone shows. Without a zone, the clock of the browser. */
function clockFields(date: Date, timeZone?: string) {
  if (timeZone === undefined)
    return [
      date.getFullYear(),
      date.getMonth() + 1,
      date.getDate(),
      date.getHours(),
      date.getMinutes(),
      date.getSeconds(),
    ];
  let clock = clocks.get(timeZone);
  if (!clock) {
    clock = new Intl.DateTimeFormat("en-US-u-ca-gregory-nu-latn", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    clocks.set(timeZone, clock);
  }
  const parts = clock.formatToParts(date);
  return (["year", "month", "day", "hour", "minute", "second"] as const).map(
    (type) => Number(parts.find((part) => part.type === type)!.value),
  );
}

/** An IANA time zone, or the one of the browser. An unknown name throws a RangeError. */
export function formatLocalDateTime(date: Date, timeZone?: string) {
  const [year, ...rest] = clockFields(date, timeZone);
  const [month, day, hour, minute, second] = rest.map((value) => pad(value));
  return `${pad(year, 4)}-${month}-${day}T${hour}:${minute}:${second}`;
}

export function formatOffsetDateTime(date: Date, timeZone?: string) {
  const local = formatLocalDateTime(date, timeZone);
  // The clock of a zone, read as if it were UTC, is ahead by the offset.
  const offset =
    timeZone === undefined
      ? -date.getTimezoneOffset()
      : Math.round((Date.parse(`${local}Z`) - date.getTime()) / 60_000);
  const magnitude = Math.abs(offset);
  return (
    local +
    `${offset < 0 ? "-" : "+"}${pad(Math.floor(magnitude / 60))}:${pad(magnitude % 60)}`
  );
}
