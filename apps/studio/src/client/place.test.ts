import { expect, it } from "vitest";
import { exampleOf, isAddressHere, paramsOf, routeFor } from "./place";

it("reads the values of an address", () => {
  expect(paramsOf("/assets/:id/:tab?", "/assets/a%201?as=Mina#x")).toEqual({
    id: "a 1",
  });
  expect(paramsOf("/assets/:id/:tab?", "/assets/a-1/log")).toEqual({
    id: "a-1",
    tab: "log",
  });
  expect(paramsOf("/a/$id", "/a/%")).toEqual({ id: "%" });
});
it("makes up an address of a route", () => {
  expect(exampleOf("/assets/:id/:tab?")).toBe("/assets/1");
  expect(exampleOf("/files/*")).toBe("/files");
  expect(exampleOf("/")).toBe("/");
});
it("finds the route with a value that may be missing", () => {
  const routes = [{ path: "/assets/:id/:tab?" }, { path: "/assets/new" }];
  expect(routeFor(routes, "/assets/a-1")?.path).toBe("/assets/:id/:tab?");
  expect(routeFor(routes, "/assets/new")?.path).toBe("/assets/new");
  expect(routeFor(routes, "/assets")).toBeUndefined();
});
it("knows what is an address of the app", () => {
  for (const yes of ["/", "/a?b=c d".replace(" ", "+"), "/a#b"])
    expect(isAddressHere(yes)).toBe(true);
  for (const no of ["", "a", "//x.dev", "/\\x.dev", "http://x.dev", "/a b"])
    expect(isAddressHere(no)).toBe(false);
});
