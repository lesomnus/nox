import { useEffect, useState } from "react";
import type { Route } from "../client/place";

export { routeFor, type Route } from "../client/place";

/** The addresses of the app, read again whenever they matter, because its files change. */
export function useRoutes(wanted: boolean) {
  const [routes, setRoutes] = useState<Route[]>();
  useEffect(() => {
    if (!wanted) return;
    let active = true;
    fetch("/__nox/routes")
      .then((response) => (response.ok ? response.json() : []))
      .catch(() => [])
      .then((next: Route[]) => active && setRoutes(next));
    return () => void (active = false);
  }, [wanted]);
  return wanted ? routes : undefined;
}
