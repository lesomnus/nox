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
  useBlocker,
} from "react-router";

const Shown = createContext(null);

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

function routesFor(place, routes) {
  const pattern = place.route ?? "*";
  const element = createElement(Screen, { route: pattern });
  const way = place.route && routes && wayTo(routes, place.route);
  if (!way) return [{ path: pattern, element }];
  const [screen, ...around] = [...way].reverse();
  return [
    around.reduce(
      (inside, layout) => ({
        ...(place.shell ? layout : silent(layout)),
        children: [inside],
      }),
      { ...silent(screen), element },
    ),
  ];
}

export function ScreenRouter({ place, routes, children }) {
  // The setup starts anew at another place.
  const [router] = useState(() =>
    createBrowserRouter(routesFor(place, routes)),
  );
  useEffect(() => () => router.dispose(), [router]);
  return createElement(
    Shown.Provider,
    { value: children },
    createElement(RouterProvider, { router }),
  );
}
