import { domainToUnicode } from "node:url";
import { expect, test } from "vitest";
import { readHost } from "./host-name";
import { canAllow } from "./network";

test("shows the letters behind a name, next to the name itself", () => {
  for (const name of [
    "xn--mnchen-3ya.de",
    "xn--80ak6aa92e.com",
    "api.xn--fsqu00a.xn--0zwm56d",
    "xn--bcher-kva.example",
    "xn--9t4b11yi5a.kr",
  ]) {
    const { raw, letters } = readHost(name);
    expect(raw).toBe(name);
    expect(letters).toBe(domainToUnicode(name));
    expect(letters).not.toBe(name);
  }
  expect(readHost("xn--bcher-kva.example:81").letters).toBe(
    "bücher.example:81",
  );
  expect(readHost("api.example.com")).toEqual({ raw: "api.example.com" });
});

test("shows no letters that could mislead further", () => {
  for (const name of [
    "xn--.com",
    "xn--a!.com",
    "xn--99999999.com",
    "xn--zzzz-",
  ])
    expect(readHost(name).letters).toBeUndefined();
  // Turns the direction of writing around.
  expect(readHost("xn--a-qin.com").letters).toBeUndefined();
});

test("says when it is not a website", () => {
  expect(readHost("localhost:4000").about).toBe(
    "a program on this computer, at port 4000",
  );
  expect(readHost("127.0.0.1").about).toBe("a program on this computer");
  expect(readHost("192.168.0.7:81").about).toMatch(/your own network/);
  expect(readHost("8.8.8.8").about).toMatch(/^an IP address,/);
});

test("only one host at a time can be let through, and never Studio's own", () => {
  const place = { port: "6010" };
  for (const host of ["a.dev", "a.dev:81", "10.0.0.1", "localhost:6011"])
    expect(canAllow(host, place), host).toBe(true);
  for (const host of [
    "*.a.dev",
    "a.dev:*",
    "*",
    "127.0.0.1:6010",
    "localhost:6010",
    "screen.localhost:6010",
    "other.localhost:6010",
    "[::1]:81",
    "a.dev/x",
    "a.dev; script-src *",
    "a dev",
    "",
  ])
    expect(canAllow(host, place), host).toBe(false);
  expect(canAllow("localhost", { port: "" })).toBe(false);
});
