// A router for one screen, with the loaders and the layouts that its route has in the app. See
// `react-router.d.mts`.
import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  createBrowserRouter,
  createPath,
  matchPath,
  RouterProvider,
  UNSAFE_RouteContext as RouteContext,
  useBlocker,
} from "react-router";

const Shown = createContext(null);
/** The routes of the app are around the page already. */
const Whole = createContext(false);

/** What the hooks of the page belong to. */
const Own = createContext(null);

/** Something with an `Outlet`, and what that shows. */
function WithOutlet({ outlet, children }) {
  const route = useContext(RouteContext);
  const own = useContext(Own) ?? route;
  return createElement(
    Own.Provider,
    { value: own },
    createElement(
      RouteContext.Provider,
      { value: { ...route, outlet } },
      children,
    ),
  );
}
/** The page. An `Outlet` in it is not the one that shows the page. */
function Page({ children }) {
  const own = useContext(Own);
  return own
    ? createElement(RouteContext.Provider, { value: own }, children)
    : children;
}
/** What the app has around a page besides its shell, such as a guard. Studio finds it in the routes. */
function Parents({ parents, children }) {
  const page = createElement(Page, null, children);
  if (useContext(Whole)) return page;
  return parents.reduceRight(
    (inside, { component, holds }) =>
      holds
        ? createElement(component, null, inside)
        : createElement(
            WithOutlet,
            { outlet: inside },
            createElement(component),
          ),
    page,
  );
}
globalThis.__noxRouter = { Parents, WithOutlet };

/** Tells Studio where the app wants to go, which then offers that page. */
function leaveFor(address) {
  // Studio holds this back. A browser without the Navigation API has it only for links.
  if ("navigation" in window) return location.assign(address);
  const link = document.createElement("a");
  link.href = address;
  document.body.append(link);
  link.click();
  link.remove();
}

function Screen({ route }) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      nextLocation.pathname !== currentLocation.pathname &&
      !matchPath(route, nextLocation.pathname),
  );
  const { state } = blocker;
  useEffect(() => {
    if (state !== "blocked") return;
    const address = createPath(blocker.location);
    blocker.reset();
    leaveFor(address);
  }, [state]);
  return useContext(Shown);
}

const joined = (base, path = "") =>
  path.startsWith("/")
    ? path
    : `${base.replace(/\/?\*?$/, "")}/${path}`.replace(/(?<=.)\/$/, "");

/** The routes that lead to an address, the outermost first. */
function wayTo(routes, wanted, base = "") {
  for (const route of routes) {
    const path = joined(base, route.path);
    const inside = route.children && wayTo(route.children, wanted, path);
    if (inside) return [route, ...inside];
    if (!route.children && path === wanted) return [route];
  }
}

const PARTS = ["Component", "element", "children"];
const without = (route, names) =>
  Object.fromEntries(
    Object.entries(route).filter(([name]) => !names.includes(name)),
  );
/** A route with its loader and its address, and nothing that it draws. */
function silent(route) {
  const { lazy, ...rest } = without(route, PARTS);
  if (!lazy) return rest;
  return {
    ...rest,
    lazy:
      typeof lazy === "function"
        ? async () => without(await lazy(), PARTS)
        : without(lazy, PARTS),
  };
}

function routesFor(place, way) {
  const pattern = place.route ?? "*";
  const element = createElement(Screen, { route: pattern });
  if (!way) return [{ path: pattern, element }];
  const [screen, ...around] = [...way].reverse();
  // The outermost one that draws something is the shell. Guards are further inside.
  const shell = way
    .slice(0, -1)
    .find((r) => r.element || r.Component || r.lazy);
  return [
    around.reduce(
      (inside, layout) => ({
        ...(place.shell || layout !== shell ? layout : silent(layout)),
        children: [inside],
      }),
      { ...silent(screen), element },
    ),
  ];
}

/** A router for each place. What the setup has around it goes on, as it does in the app. */
export function ScreenRouter(props) {
  const { path, route, shell } = props.place;
  const key = JSON.stringify([path, route, shell]);
  return createElement(PlacedRouter, { key, ...props });
}
function PlacedRouter({ place, routes, children }) {
  const [way] = useState(
    () => (place.route && routes && wayTo(routes, place.route)) || undefined,
  );
  const [router] = useState(() => createBrowserRouter(routesFor(place, way)));
  useEffect(() => () => router.dispose(), [router]);
  return createElement(
    Shown.Provider,
    { value: children },
    createElement(
      Whole.Provider,
      { value: !!way },
      createElement(RouterProvider, { router }),
    ),
  );
}
