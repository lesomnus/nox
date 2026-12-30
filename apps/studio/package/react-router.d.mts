import type { ReactElement, ReactNode } from "react";
import type { RouteObject } from "react-router";
import type { ScreenPlace } from "./index.mjs";

/**
 * A router of React Router 7 with one page, for the `wrapper` of a setup. Hooks such as `useParams`
 * and `useNavigate` work as in the app. When the app goes to another page, the screen stays and
 * Studio offers to open that page.
 */
export function ScreenRouter(props: {
  /** What the wrapper gets. */
  place: ScreenPlace;
  /**
   * The route objects of the app. The page then has its loader and action, and those of the layouts
   * around it, which draw something only if `place.shell` is on. Without them it has a route with
   * the same address and nothing else. For elements, use `createRoutesFromElements`.
   */
  routes?: readonly RouteObject[];
  children: ReactNode;
}): ReactElement;
