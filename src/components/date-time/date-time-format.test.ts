import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DateTime } from "./date-time";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatOffsetDateTime,
  formatRelativeDateTime,
} from "./date-time-format";

afterEach(() => vi.restoreAllMocks());

describe("local timestamps with numeric offsets", () => {
  it.each([
    [0, "+00:00"],
    [-540, "+09:00"],
    [-330, "+05:30"],
    [-345, "+05:45"],
    [210, "-03:30"],
    [300, "-05:00"],
  ])(
    "preserves timezone offset %s including fractional hours",
    (offset, suffix) => {
      const date = new Date(2026, 9, 20, 2, 38, 19);
      vi.spyOn(date, "getTimezoneOffset").mockReturnValue(offset);
      expect(formatOffsetDateTime(date)).toBe(`2026-10-20T02:38:19${suffix}`);
    },
  );
  it("pads local calendar and clock fields", () => {
    const date = new Date(2026, 0, 2, 3, 4, 5);
    vi.spyOn(date, "getTimezoneOffset").mockReturnValue(0);
    expect(formatOffsetDateTime(date)).toBe("2026-01-02T03:04:05+00:00");
  });
});

describe("compact relative times", () => {
  const now = Date.parse("2026-11-07T12:00:00Z");
  it.each([
    [0, "now"],
    [-59_000, "now"],
    [-60_000, "1m ago"],
    [-5 * 60_000, "5m ago"],
    [-2 * 3_600_000, "2h ago"],
    [-86_400_000, "1d ago"],
    [-7 * 86_400_000, "1w ago"],
    [-30 * 86_400_000, "1mo ago"],
    [-365 * 86_400_000, "1y ago"],
    [2 * 3_600_000, "in 2h"],
  ])("formats offset %s as %s", (offset, expected) => {
    expect(
      formatRelativeDateTime(new Date(now + offset), "en", now, {
        compact: true,
      }),
    ).toBe(expected);
  });
  it("keeps existing long formatting and honors the caller's locale", () => {
    const date = new Date(now - 5 * 60_000);
    expect(formatRelativeDateTime(date, "en", now)).toBe("5 minutes ago");
    expect(formatRelativeDateTime(date, "ko", now, { compact: true })).toBe(
      "5분 전",
    );
    expect(formatRelativeDateTime(new Date(now - 86_400_000), "en", now)).toBe(
      "yesterday",
    );
  });
});

it("shows the local date alone", () => {
  const output = renderToStaticMarkup(
    createElement(DateTime, { value: new Date(2026, 9, 20), showTime: false }),
  );
  expect(output).toMatch(/datetime="2026-10-20"/i);
  expect(output.replace(/<[^>]*>/g, "")).toBe("2026-10-20");
});

describe("dates in the time zone of the app", () => {
  const show = (props: object) =>
    renderToStaticMarkup(
      createElement(DateTime, { value: "2026-10-20T02:38:19Z", ...props }),
    ).replace(/<[^>]*>/g, "");
  it.each([
    ["Asia/Seoul", "2026-10-20T11:38:19+09:00"],
    ["America/New_York", "2026-10-19T22:38:19-04:00"],
    ["Asia/Kathmandu", "2026-10-20T08:23:19+05:45"],
    ["America/St_Johns", "2026-10-20T00:08:19-02:30"],
    ["UTC", "2026-10-20T02:38:19+00:00"],
  ])("writes %s as %s", (timeZone, expected) => {
    expect(show({ timeZone })).toBe(expected);
    expect(show({ timeZone, showOffset: false })).toBe(expected.slice(0, 19));
    expect(show({ timeZone, showTime: false })).toBe(expected.slice(0, 10));
  });
  it("follows daylight saving, midnight and milliseconds", () => {
    const zone = "America/New_York";
    expect(
      formatOffsetDateTime(new Date("2026-01-20T05:00:00.900Z"), zone),
    ).toBe("2026-01-20T00:00:00-05:00");
  });
  it("writes the date as the language does", () => {
    const format = { dateStyle: "long" } as const;
    expect(show({ timeZone: "Asia/Seoul", locale: "ko", format })).toBe(
      "2026년 10월 20일",
    );
    expect(show({ timeZone: "America/New_York", format })).toBe(
      "October 19, 2026",
    );
    expect(show({ value: null, format })).toBe("–");
  });
});
