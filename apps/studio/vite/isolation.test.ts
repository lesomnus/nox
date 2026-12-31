// @vitest-environment node
import { expect, it } from "vitest";
import {
  cookieInFrame,
  devicesOf,
  isolationHeaders,
  isolationOf,
} from "./isolation";

const isolated = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};
it("does what the server of the app does, unless the project says otherwise", () => {
  expect(isolationOf(undefined)).toBeUndefined();
  expect(isolationOf(undefined, isolated)).toBe("require-corp");
  expect(
    isolationOf(undefined, {
      ...isolated,
      "Cross-Origin-Embedder-Policy": "credentialless",
    }),
  ).toBe("credentialless");
  // One of the two alone gives nothing to the app either.
  expect(
    isolationOf(undefined, { "Cross-Origin-Embedder-Policy": "require-corp" }),
  ).toBeUndefined();
  expect(isolationOf(false, isolated)).toBeUndefined();
  expect(isolationOf(true)).toBe("require-corp");
  expect(isolationOf("credentialless", isolated)).toBe("credentialless");
  expect(() => isolationOf("yes" as "require-corp")).toThrow("“yes”");
});
it("gives screens the devices that the project names, unless the app denies them", () => {
  expect(devicesOf(undefined)).toBeUndefined();
  expect(devicesOf(["camera", "microphone"])).toEqual(["camera", "microphone"]);
  expect(
    devicesOf(["camera", "microphone"], {
      "Permissions-Policy": "geolocation=(), camera = ()",
    }),
  ).toEqual(["microphone"]);
});
it("takes only these headers from the app", () => {
  expect(
    isolationHeaders({ ...isolated, "Content-Security-Policy": "x" }),
  ).toEqual(isolated);
});
it("has a cookie stay in the frame, and changes nothing else about it", () => {
  expect(
    cookieInFrame(
      "loft=a=b; Path=/; HttpOnly; Max-Age=60; SameSite=Lax; Domain=localhost",
    ),
  ).toBe(
    "loft=a=b; Path=/; HttpOnly; Max-Age=60; SameSite=None; Secure; Partitioned",
  );
  expect(cookieInFrame("a=1; secure; samesite=strict")).toBe(
    "a=1; SameSite=None; Secure; Partitioned",
  );
});
