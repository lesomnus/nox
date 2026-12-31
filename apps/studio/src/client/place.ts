/** An address of the app with the file of its screen. */
export type Route = {
  path: string;
  file: string;
  /** The export that it shows, unless that is the default one. */
  name?: string;
  /** Only the name of the file says so. */
  guessed?: true;
  /** What the app has around the page, such as a guard, the outermost first. */
  parents?: readonly Parent[];
};
/** A component around a page that needs no properties, so that Studio can render it. */
export type Parent = {
  file: string;
  /** Its export, or its name in the file. */
  name: string;
  /** The file keeps it to itself. */
  own?: true;
  /** The page is its child, and not in an `Outlet`. */
  holds?: true;
  /** Where Vite serves it, for the frame. */
  url?: string;
};

const partsOf = (path: string) =>
  path
    .replace(/[?#].*$/s, "")
    .split("/")
    .filter(Boolean);
/** A question mark in a route says that the part before it may be missing. */
const wordsOf = (route: string) => route.split("/").filter(Boolean);
const VALUE = /^[:$](.+?)(\?)?$/;

/** How well a route fits, or nothing if it does not. A word counts for more than any value. */
function fitOf(route: string, parts: readonly string[]) {
  const wanted = wordsOf(route);
  // A route for everything else is no screen of this address.
  if (wanted.length < parts.length || wanted.some((p) => p.includes("*")))
    return;
  let fit = 0;
  for (const [i, part] of wanted.entries())
    if (i >= parts.length) {
      if (!part.endsWith("?")) return;
    } else if (part === parts[i]) fit++;
    else if (!VALUE.test(part)) return;
  return fit;
}

/** The route of an address that the app goes to, unless it is on another site. */
export function routeFor<R extends Pick<Route, "path">>(
  routes: readonly R[],
  url: string,
) {
  if (!url.startsWith("/") || url.startsWith("//")) return;
  const parts = partsOf(url);
  let best: { route: R; fit: number } | undefined;
  for (const route of routes) {
    const fit = fitOf(route.path, parts);
    if (fit === undefined || (best && best.fit >= fit)) continue;
    best = { route, fit };
  }
  return best?.route;
}

/** The values that an address has in the place of the names in a route. */
export function paramsOf(route: string, url: string): Record<string, string> {
  const parts = partsOf(url);
  return Object.fromEntries(
    wordsOf(route).flatMap((part, i) => {
      const [, name] = VALUE.exec(part) ?? [];
      if (!name || parts[i] === undefined) return [];
      try {
        return [[name, decodeURIComponent(parts[i])]];
      } catch {
        return [[name, parts[i]]];
      }
    }),
  );
}

/** An address for a route. Nobody knows which values the app has, and `1` is often one. */
export const exampleOf = (route: string) =>
  `/${wordsOf(route)
    .filter((part) => !part.includes("*") && !part.endsWith("?"))
    .map((part) => (VALUE.test(part) ? "1" : part))
    .join("/")}`;

/** Whether this can be an address of the app. */
export const isAddressHere = (text: string) =>
  /^\/(?![/\\])[^\s\\]*$/.test(text);
