import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { noProject } from "../../../tooling/catalog";
import {
  AppRoutes,
  filesOfApp,
  guessedPath,
  routesIn,
  routesOf,
} from "./routes";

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
    { path: "/", name: "Home", parents: [{ name: "Layout" }] },
    {
      path: "/orders",
      name: "Orders",
      parents: [{ name: "Layout" }, { name: "Guard", holds: true }],
    },
    // Nobody but the app knows the properties of the last one.
    { path: "/orders/:id", name: "Order", parents: [{ name: "Layout" }] },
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

it("names what the app has around a page, except for what the setup takes care of", async () => {
  const files = {
    "around/router.tsx": `import { Route, Outlet, Navigate } from "react-router";
import { Shell } from "./shell";
import { Old } from "./old";
import Page from "./page";
function Guard() { return <Outlet />; }
export const App = ({ who }) => (
  <Route element={<Shell />}>
    <Route element={<Bar who={who}><Outlet /></Bar>}>
      <Route element={<Old><Outlet /></Old>}>
        <Route element={<Guard />}>
          <Route path="/page/:id" element={<Page />} />
        </Route>
      </Route>
    </Route>
  </Route>
);`,
    "around/shell.tsx": "export function Shell() {}",
    "around/old.tsx": "export function Old() {}",
    "around/page.tsx": "export default function Page() {}",
    "around/studio/setup.tsx": `import { Live } from "./live";`,
    "around/studio/live.tsx": `import { Shell } from "../shell";`,
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  const at = join(root, "around");
  const old = { file: "old.tsx", name: "Old", holds: true };
  const guard = { file: "router.tsx", name: "Guard", own: true };
  const [page] = await routesOf(at, noProject, [], "studio/setup.tsx");
  expect(page.parents).toEqual([old, guard]);
  const [without] = await routesOf(at, noProject, []);
  expect(without.parents).toEqual([
    { file: "shell.tsx", name: "Shell" },
    old,
    guard,
  ]);
  // Running this file again would start a second router.
  const router = files["around/router.tsx"];
  writeFileSync(join(at, "router.tsx"), `${router}\ncreateBrowserRouter([]);`);
  const [started] = await routesOf(at, noProject, [], "studio/setup.tsx");
  expect(started.parents).toEqual([old]);
});

it("knows which files the app has in the same document as its pages", async () => {
  const files = {
    "one/main.tsx": `import "./start";
import { App } from "./router";
createRoot(document.body).render(<App />);`,
    "one/start.ts": `import("./later");`,
    "one/later.tsx": "export const Later = () => null;",
    "one/router.tsx": `import { Page } from "./pages";
const Late = lazy(() => import("./late"));
export const App = () => <><Route path="/" element={<Page />} /><Route path="/late" element={<Late />} /></>;`,
    "one/pages/index.ts": `export * from "./page";`,
    "one/pages/page.tsx": `import type { Props } from "../types";
import PageView from "./page.view";
export function Page() { return <PageView />; }`,
    "one/pages/page.view.tsx": "export default () => null;",
    "one/types.tsx": "export type Props = {};",
    "one/late.tsx": `import { Page } from "./pages"; export default () => <Page />;`,
    "one/alone.tsx": "export default () => null;",
    "one/alone.test.tsx": `import Alone from "./alone";`,
    // Nothing leads from one of its pages to another.
    "none/home.tsx": "export default () => null;",
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  const appIn = (name: string, screens: string[] = []) => {
    const at = join(root, name);
    return new AppRoutes(
      () => routesOf(at, noProject, screens),
      (routes) => filesOfApp(at, noProject, routes),
    );
  };
  const one = appIn("one", ["alone.tsx"]);
  for (const file of ["later.tsx", "pages/page.tsx", "pages/page.view.tsx"])
    expect(await one.has(file), file).toBe(true);
  expect(await one.has("late.tsx")).toBe(true);
  for (const file of ["alone.tsx", "types.tsx", "gone.tsx"])
    expect(await one.has(file), file).toBe(false);
  // It notices that the app has another page now.
  writeFileSync(
    join(root, "one/late.tsx"),
    `import Alone from "./alone"; export default () => <Alone />;`,
  );
  one.changed("late.tsx");
  expect(await one.has("alone.tsx")).toBe(true);
  expect(await appIn("none", ["home.tsx"]).has("home.tsx")).toBe(false);
});
