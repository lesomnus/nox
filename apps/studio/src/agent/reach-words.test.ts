import { expect, test } from "vitest";
import { openGrants, type Capability, type Task } from "../client";
import { limitOf, permissionFor, wordsFor } from "./reach-words";

const some = (c: Partial<Capability>): Capability => ({
  document: "d-1",
  kind: "network",
  name: "fetch",
  host: null,
  address: null,
  unclear: null,
  grant: null,
  line: 1,
  missing: false,
  ...c,
});
const host = some({
  host: "a.dev",
  address: "https://a.dev/x",
  grant: "a.dev",
});

test("says what the code does without a word of code where it can", () => {
  expect(wordsFor(host)).toBe("Talks to a.dev with fetch");
  expect(permissionFor(host)).toBe("Let it talk to a.dev");
  const later = some({ unclear: "address", grant: "runtime:1" });
  expect(wordsFor(later)).toBe(
    "Talks to an address worked out at run time with fetch",
  );
  const hidden = some({ name: "window[…]", unclear: "computed", grant: "r" });
  expect(wordsFor(hidden)).toContain("May reach the network through window[…]");
  expect(wordsFor(some({ address: "/api" }))).toBe(
    "Asks this app’s own server for /api with fetch",
  );
  const pad = some({ kind: "import", name: "left-pad", missing: true });
  expect(wordsFor(pad)).toBe("Loads left-pad, which is not in package.json");
});

test("a tick does not widen the policy, and the card says so", () => {
  expect(limitOf(host, { mode: "open", hosts: [] })).toBeUndefined();
  expect(limitOf(host, { mode: "listed", hosts: ["a.dev"] })).toBeUndefined();
  expect(limitOf(host, { mode: "same-origin", hosts: [] })).toContain(
    "blocks a.dev",
  );
  expect(limitOf(host, { mode: "listed", hosts: ["b.dev"] })).toContain(
    "blocks a.dev",
  );
});

test("asks once for each host that nobody agreed to", () => {
  const socket = { ...host, name: "WebSocket" };
  const other = some({ host: "b.dev", grant: "b.dev" });
  const task = {
    capabilities: [host, socket, other, some({ address: "/x" })],
    acknowledged: ["b.dev"],
  } as unknown as Task;
  expect(openGrants(task)).toEqual([host]);
});
