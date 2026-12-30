import { expect, it } from "vitest";
import { routeFor } from "./routes";

const routes = [
  { path: "*", file: "lost.tsx" },
  { path: "/", file: "home.tsx" },
  { path: "/orders/:id", file: "order.tsx" },
  { path: "/orders/new", file: "new.tsx" },
  { path: "/orders", file: "orders.tsx" },
];
it.each([
  ["/", "home.tsx"],
  ["/?tab=1", "home.tsx"],
  ["/orders/", "orders.tsx"],
  ["/orders/12#notes", "order.tsx"],
  ["/orders/new", "new.tsx"],
  ["/orders/12/notes", undefined],
  ["https://example.com/orders", undefined],
  ["//example.com", undefined],
])("finds the screen of %s", (url, file) =>
  expect(routeFor(routes, url)?.file).toBe(file),
);
