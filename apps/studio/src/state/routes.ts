import { useEffect, useState } from "react";

/** An address of the app with the file of its screen. `guessed` if only the file name says so. */
export type Route = { path: string; file: string; guessed?: true };

const partsOf = (path: string) =>
  path
    .replace(/[?#].*$/s, "")
    .split("/")
    .filter(Boolean);
/** How well a route fits, or nothing if it does not. A word counts for more than any value. */
function fitOf(route: string, parts: readonly string[]) {
  const wanted = partsOf(route);
  // A route for everything else is no screen of this address.
  if (wanted.length !== parts.length || wanted.some((p) => p.includes("*")))
    return;
  let fit = 0;
  for (const [i, part] of wanted.entries())
    if (part === parts[i]) fit++;
    else if (!/^[:$]/.test(part)) return;
  return fit;
}
/** The route of an address that the app goes to, unless it is on another site. */
export function routeFor(routes: readonly Route[], url: string) {
  if (!url.startsWith("/") || url.startsWith("//")) return;
  const parts = partsOf(url);
  let best: { route: Route; fit: number } | undefined;
  for (const route of routes) {
    const fit = fitOf(route.path, parts);
    if (fit === undefined || (best && best.fit >= fit)) continue;
    best = { route, fit };
  }
  return best?.route;
}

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
