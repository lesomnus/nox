import { expect, test } from "vitest";
import { blockedIn } from "./blocked-reports";

const report = (more: object) => ({
  "csp-report": {
    "blocked-uri": "http://a.dev/x",
    "effective-directive": "connect-src",
    "status-code": 0,
    disposition: "enforce",
    ...more,
  },
});

test("takes the reports of workers", () => {
  expect(blockedIn(report({}))).toEqual({
    url: "http://a.dev/x",
    directive: "connect-src",
  });
  const long = blockedIn(report({ "blocked-uri": "x".repeat(9999) }));
  expect(long?.url).toHaveLength(2000);
});

test("leaves out what a document tells by itself, and what is no report", () => {
  expect(blockedIn(report({ "status-code": 200 }))).toBeUndefined();
  expect(blockedIn(report({ disposition: "report" }))).toBeUndefined();
  expect(blockedIn(report({ "blocked-uri": 1 }))).toBeUndefined();
  for (const body of [null, 1, "x", [], {}, { "csp-report": 1 }])
    expect(blockedIn(body)).toBeUndefined();
});
