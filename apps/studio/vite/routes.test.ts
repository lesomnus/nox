import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { noProject } from "../../../tooling/catalog";
import { guessedPath, routesIn, routesOf } from "./routes";

it("reads routes that are elements", async () => {
  expect(
    await routesIn(
      `import { Route, Routes } from "react-router";
export const App = () => (
  <Routes>
    <Route path="/" element={<Layout />}>
      <Route index element={<Home />} />
      <Route path="orders" element={<Guard><Orders all /></Guard>} />
      <Route path="orders/:id" element={<Suspense fallback={<Wait />}><Order /></Suspense>} />
      <Route path={path} element={<Never />} />
    </Route>
    <Route path="/help"><Help /></Route>
    <Route path="/old" component={Old} />
  </Routes>
);`,
      "app.tsx",
    ),
  ).toEqual([
    { path: "/", name: "Home" },
    { path: "/orders", name: "Orders" },
    { path: "/orders/:id", name: "Order" },
    { path: "/help", name: "Help" },
    { path: "/old", name: "Old" },
  ]);
});

it("reads routes that are objects, also those that load later", async () => {
  expect(
    await routesIn(
      `import { createBrowserRouter } from "react-router-dom";
const Orders = lazy(() => import("./orders"));
createBrowserRouter([
  {
    path: "/team",
    children: [
      { index: true, Component: Team },
      { path: "orders", element: <Orders /> },
      { path: "tasks", lazy: () => import("./tasks") },
    ],
  },
]);
const other = { path: "/x", title: "no route" };`,
      "routes.tsx",
    ),
  ).toEqual([
    { path: "/team", name: "Team" },
    { path: "/team/orders", module: "./orders" },
    { path: "/team/tasks", module: "./tasks", from: "Component" },
  ]);
});

it("reads nothing where no router is", async () => {
  expect(
    await routesIn(`const a = [{ path: "/x", element: <A /> }];`, "a.tsx"),
  ).toEqual([]);
  expect(await routesIn(`import "react-router"; const a = ;`, "a.tsx")).toEqual(
    [],
  );
});

it.each([
  ["src/pages/orders.tsx", "/orders"],
  ["src/pages/orders/index.tsx", "/orders"],
  ["src/app/(shop)/orders/[id]/page.tsx", "/orders/:id"],
  ["src/app/page.tsx", "/"],
  ["src/screens/OrderDetailPage.tsx", "/order-detail"],
  ["src/orders.tsx", "/orders"],
  ["src/home.tsx", "/"],
  ["pages.tsx", "/pages"],
])("takes %s for %s", (file, path) => expect(guessedPath(file)).toBe(path));

const root = mkdtempSync(join(tmpdir(), "nox-routes-"));
afterAll(() => rmSync(root, { recursive: true }));
it("finds the files of the routes, and offers the other screens", async () => {
  for (const [name, text] of Object.entries({
    "src/router.tsx": `import { Route } from "wouter";
import { Orders } from "./parts";
import Help from "./help";
const Late = lazy(() => import("./late"));
const Own = () => <p />;
export const all = <><Route path="/o" component={Orders} /><Route path="/help"><Help /></Route>
<Route path="/late" component={Late} /><Route path="/own" component={Own} /><Route path="/gone" component={Gone} /></>;`,
    "src/parts/index.ts": `export { Orders } from "./orders";`,
    "src/parts/orders.tsx": `export function Orders() { return <p />; }`,
    "src/help.tsx": `export default function Help() { return <p />; }`,
    "src/late.tsx": `export default function Late() { return <p />; }`,
    "src/team.tsx": `export default function Team() { return <p />; }`,
  })) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  expect(
    await routesOf(root, noProject, ["src/help.tsx", "src/team.tsx"]),
  ).toEqual([
    { path: "/o", file: "src/parts/orders.tsx", name: "Orders" },
    { path: "/help", file: "src/help.tsx" },
    { path: "/late", file: "src/late.tsx" },
    { path: "/own", file: "src/router.tsx", name: "Own" },
    { path: "/team", file: "src/team.tsx", guessed: true },
  ]);
});
