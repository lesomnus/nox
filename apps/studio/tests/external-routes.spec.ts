import { open, test } from "./external";
import { expect } from "./studio";

// An app with the route objects of React Router: loaders, a layout with an outlet, and pages that
// load later.
const routes = `import { Link, Outlet, type RouteObject } from "react-router-dom";
import { Orders } from "./pages/orders";

function Layout() {
  return <><nav><Link to="/orders">Orders</Link></nav><Outlet context="from the layout" /></>;
}
export const routes: RouteObject[] = [
  {
    path: "/",
    id: "root",
    element: <Layout />,
    loader: () => ({ shop: "Northwind" }),
    children: [
      { path: "orders", element: <Orders />, loader: () => ["o-1", "o-2"] },
      { path: "orders/:id", lazy: () => import("./pages/order") },
    ],
  },
];
`;
const orders = `import { Link, useLoaderData, useRouteLoaderData } from "react-router-dom";

export function Orders() {
  const orders = useLoaderData<string[]>();
  const { shop } = useRouteLoaderData<{ shop: string }>("root")!;
  return (
    <main>
      <h1>Orders of {shop}</h1>
      {orders.map((id) => (
        <Link key={id} to={"/orders/" + id}>{id}</Link>
      ))}
    </main>
  );
}
`;
const order = `import { useLoaderData, type LoaderFunctionArgs } from "react-router-dom";

export const loader = ({ params }: LoaderFunctionArgs) => "Order " + params.id;
export function Component() {
  return <h1>{useLoaderData<string>()}</h1>;
}
`;
const setup = `import { defineSetup } from "@lesomnus/nox-studio";
import { ScreenRouter } from "@lesomnus/nox-studio/react-router";
import { routes } from "../src/routes";

export default defineSetup({
  wrapper: ({ children, place }) => (
    <ScreenRouter place={place} routes={routes}>{children}</ScreenRouter>
  ),
  shell: true,
});
`;
test.use({
  example: {
    name: "studio-sandbox",
    screen: "src/pages/orders.tsx",
    files: {
      "src/routes.tsx": routes,
      "src/pages/orders.tsx": orders,
      "src/pages/order.tsx": order,
      "studio/setup.tsx": setup,
      "nox-studio.config.ts": `export default { screens: "src/pages/order*.tsx", screen: "src/pages/orders.tsx", setup: "studio/setup.tsx" };\n`,
    },
  },
});

test("a page has the loaders of its routes, and the layout on demand", async ({
  studio,
}) => {
  const { page } = studio;
  const screen = studio.screen().locator("#root");
  await expect(screen).toContainText("Orders of Northwind");
  await expect(screen).toContainText("o-2");
  await expect(screen.getByRole("navigation")).toHaveCount(0);
  const shell = page.getByRole("switch", { name: "With the app around it" });
  await shell.click();
  await expect(screen.getByRole("navigation")).toContainText("Orders");
  await expect(screen).toContainText("Orders of Northwind");

  await page.getByRole("radio", { name: "Preview" }).check();
  await screen.getByRole("link", { name: "o-2" }).click();
  await expect(screen).toContainText("Orders of Northwind");
  await page.getByRole("button", { name: "Open order" }).click();
  await expect(screen.getByRole("heading")).toHaveText("Order o-2");
  await expect(screen.getByRole("navigation")).toBeVisible();

  await page.getByRole("radio", { name: "Design" }).check();
  await shell.click();
  await expect(screen.getByRole("navigation")).toHaveCount(0);
  await open(studio, "orders");
  await expect(screen).toContainText("Orders of Northwind");
});
