import { expect, test } from "vitest";
import { reaches } from "../src/client/network";
import {
  frameNetwork,
  networkFrom,
  screenPolicy,
  studioPolicy,
} from "./network";

const place = { port: ":6010" };
const directives = (policy: string) =>
  Object.fromEntries(
    policy.split("; ").map((part) => {
      const [name, ...sources] = part.split(" ");
      return [name, sources];
    }),
  );

test("open leaves the network as it is in any browser", () => {
  const ancestors =
    "frame-ancestors http://127.0.0.1:6010 http://localhost:6010";
  expect(screenPolicy(frameNetwork("open"), place)).toBe(ancestors);
  expect(studioPolicy(frameNetwork("open"), place)).toBe(
    "frame-ancestors 'self'",
  );
});

test("same-origin has no address of anybody else in it", () => {
  const network = frameNetwork("same-origin", ["api.example.com"]);
  expect(network.hosts).toEqual([]);
  const policy = screenPolicy(network, place);
  const hosts = policy.match(/\w+:\/\/[^ ;]+/g);
  expect(new Set(hosts)).toEqual(
    new Set([
      "ws://screen.localhost:6010",
      "http://127.0.0.1:6010",
      "http://localhost:6010",
    ]),
  );
  expect(policy).not.toMatch(/\*|https?:[ ;]/);
  const all = directives(policy);
  for (const name of [
    "default-src",
    "script-src",
    "connect-src",
    "img-src",
    "font-src",
    "style-src",
    "media-src",
    "frame-src",
    "worker-src",
    "form-action",
    "base-uri",
  ])
    expect(all[name]).toContain("'self'");
  expect(all["object-src"]).toEqual(["'none'"]);
  // A frame that leaves takes its own policy with it.
  expect(studioPolicy(network, place)).toBe(
    "frame-ancestors 'self'; frame-src 'self' http://screen.localhost:6010",
  );
});

test("listed adds its hosts to each way out, and nothing else", () => {
  const network = frameNetwork("listed", [" API.example.com ", "*.cdn.dev:81"]);
  const all = directives(screenPolicy(network, place));
  expect(all["connect-src"]).toContain("wss://api.example.com");
  expect(all["img-src"]).toContain("https://*.cdn.dev:81");
  expect(all["form-action"]).toContain("http://api.example.com");
  expect(all["base-uri"]).toEqual(["'self'"]);
  expect(reaches(network, "api.example.com")).toBe(true);
  expect(reaches(network, "api.example.com:8080")).toBe(false);
  expect(reaches(network, "a.cdn.dev:81")).toBe(true);
  expect(reaches(network, "cdn.dev:81")).toBe(false);
  expect(reaches(network, "evilcdn.dev:81")).toBe(false);
});

test("updates can come from another port", () => {
  const network = frameNetwork("same-origin");
  const updates = "ws://screen.localhost:24678";
  const policy = screenPolicy(network, { ...place, updates });
  expect(directives(policy)["connect-src"]).toContain(updates);
});

test("a mistake stops the start and opens nothing", () => {
  expect(() => frameNetwork("closed")).toThrow(/open, listed, same-origin/);
  for (const host of [
    "*",
    "https://a.dev",
    "a.dev/x",
    "a.dev; script-src *",
    "'unsafe-inline'",
    "[::1]",
  ])
    expect(() => frameNetwork("listed", [host])).toThrow(/is not a host/);
});

test("the environment wins over the project", () => {
  const env = {
    NOX_STUDIO_FRAME_NETWORK: "listed",
    NOX_STUDIO_FRAME_HOSTS: "a.dev,b.dev:80",
  };
  const network = networkFrom("open", ["c.dev"], env as never);
  expect(network).toEqual({ mode: "listed", hosts: ["a.dev", "b.dev:80"] });
  const none = {} as never;
  expect(networkFrom("same-origin", [], none).mode).toBe("same-origin");
  expect(networkFrom("open", ["a.dev"], none).mode).toBe("open");
});

test("without a mode the screens stay at home, or with the hosts of the list", () => {
  const none = {} as never;
  expect(networkFrom(undefined, undefined, none).mode).toBe("same-origin");
  expect(networkFrom(undefined, [], none).mode).toBe("same-origin");
  const listed = { mode: "listed", hosts: ["a.dev"] };
  expect(networkFrom(undefined, ["a.dev"], none)).toEqual(listed);
  const env = { NOX_STUDIO_FRAME_HOSTS: "a.dev" } as never;
  expect(networkFrom(undefined, undefined, env)).toEqual(listed);
  expect(networkFrom("same-origin", undefined, env).mode).toBe("same-origin");
});
