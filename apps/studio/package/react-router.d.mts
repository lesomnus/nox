import type { ReactElement, ReactNode } from "react";
import type { RouteObject } from "react-router";
import type { ScreenPlace } from "./index.mjs";

/**
 * A router of React Router 7 with one page, for the `wrapper` of a setup. Hooks such as `useParams`
 * and `useNavigate` work as in the app. When the app goes to another page, the screen stays and
 * Studio offers to open that page.
 *
 * It starts anew at another address with everything inside of it. What the wrapper has around it goes
 * on, as it does in the app.
 */
export function ScreenRouter(props: {
  /** What the wrapper gets. */
  place: ScreenPlace;
  /**
   * The route objects of the app. The page then has its loader and action, and all the routes around
   * it. The outermost one that draws something is the shell, and does so only if `place.shell` is on.
   *
   * Without them the page has a route with the same address. What the app has around it, such as
   * a guard or a layout, Studio finds in the code of its router, as long as it needs no properties
   * and the setup does not import it.
   */
  routes?: readonly RouteObject[];
  children: ReactNode;
}): ReactElement;
