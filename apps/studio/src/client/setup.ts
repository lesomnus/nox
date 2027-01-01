import { createElement, type ComponentType, type ReactNode } from "react";
import type {
  ScreenPlace,
  ScreenSetup,
  StudioSetup,
} from "../../package/index.mjs";
import { exampleOf, paramsOf, routeFor, type Route } from "./place";

let setup: StudioSetup = {};
let broken: string | undefined;
/** Takes over what the app says about its screens. Call it before the first one is rendered. */
export async function loadSetup(
  load: () => Promise<{ default?: StudioSetup }>,
) {
  setup = {};
  broken = undefined;
  try {
    setup = (await load()).default ?? {};
  } catch (e) {
    broken = `The setup module threw: ${e instanceof Error ? e.message : e}`;
  }
}
export const wrapper = () => setup.wrapper;

/** What the app has around a page, ready to render. */
export type Around = { component: ComponentType<any>; holds?: boolean };
/** What the helper for a router does with it. See `package/react-router.mjs`. */
type Helper = {
  Parents: ComponentType<{ parents: readonly Around[]; children: ReactNode }>;
  WithOutlet: ComponentType<{ outlet: ReactNode; children: ReactNode }>;
};
declare global {
  var __noxRouter: Helper | undefined;
}
export const routerHelper = () => globalThis.__noxRouter;
/**
 * Whether the wrapper goes on at another address, as what the app has around its router does. The
 * helper then starts a router for each address. Without it, nobody knows whether the wrapper hears
 * of another one.
 */
export const keepsWrapper = () => !!routerHelper();
const loadedParents = new Map<string, ComponentType<any>>();
/** Loads what is around these pages. One that does not load is left out, and the console says so. */
export async function loadParents(next: readonly Route[]) {
  // Without the helper nobody could render them, and the setup may do that by itself.
  if (!routerHelper()) return;
  await Promise.all(
    next
      .flatMap((r) => r.parents ?? [])
      .map(async ({ url, name, own }) => {
        if (!url) return;
        try {
          const module = await import(/* @vite-ignore */ url);
          const component = module[own ? "__noxOwn" : name];
          if (isComponent(component)) loadedParents.set(url + name, component);
        } catch (e) {
          console.warn(`Studio shows the page without ${name}:`, e);
        }
      }),
  );
}
/** What the app has around the page that is open. */
export function parentsNow(path: string): Around[] {
  if (alone !== undefined) return [];
  const address = addressIn(path);
  const route = address === undefined ? usual : routeFor(routes, address);
  return (route?.parents ?? []).flatMap(({ url, name, holds }) => {
    const component = loadedParents.get(`${url}${name}`);
    return component ? { component, holds } : [];
  });
}

let routes: readonly Route[] = [];
/** Where the app shows the file that is open. */
export const giveRoutes = (next: readonly Route[]) => void (routes = next);
/** What somebody chose in Studio. */
let wanted: {
  address?: string;
  shell?: boolean;
  /** The page that a component by itself belongs to. */
  page?: { path: string; route: string };
} = {};
export function givePlace(next: typeof wanted) {
  wanted = next;
  owned = true;
}
let owned = false;
/** The page is a frame of Studio, whose address is that of the screen. Others keep their own. */
export const ownsAddress = () => owned;
/** The route of the component that the file shows if nothing names one. */
let usual: Route | undefined;

const addressIn = (path: string) =>
  wanted.address ??
  (alone === undefined ? setup.screens?.[path]?.address : undefined);
/** Where in the app the screen is. */
export function placeOf(path: string): ScreenPlace {
  const { page } = wanted;
  // What it needs around it is what the page has there, such as data that the app gets once.
  if (page)
    return { ...page, params: paramsOf(page.route, page.path), shell: false };
  const address = addressIn(path);
  const route = address === undefined ? usual : routeFor(routes, address);
  const at = address ?? (route ? exampleOf(route.path) : "/");
  return {
    path: at,
    ...(route && { route: route.path }),
    params: route ? paramsOf(route.path, at) : {},
    shell: hasShell() && !!wanted.shell,
  };
}
/** Whether the screen can be shown with what the app has around its pages. */
export const hasShell = () => alone === undefined && !!setup.shell;
/** What goes around the screen now, if the setup leaves that to Studio. */
export const shellNow = () =>
  hasShell() && wanted.shell && setup.shell !== true ? setup.shell : undefined;
/** The export that the file shows, if that is not up to Studio. */
export function exportOf(path: string): string | undefined {
  if (alone !== undefined) return;
  const address = addressIn(path);
  const route = address === undefined ? undefined : routeFor(routes, address);
  return route
    ? (route.name ?? "default")
    : (setup.screens?.[path]?.export ?? usual?.name);
}
let given: Readonly<Record<string, unknown>> | undefined;
let handlers: Readonly<Record<string, unknown>> | undefined;
/** Functions that do nothing, for a screen that cannot do without them. */
export function giveHandlers(names: readonly string[] | undefined) {
  if (names?.join() === Object.keys(handlers ?? {}).join()) return;
  handlers = names?.length
    ? Object.fromEntries(names.map((name) => [name, () => {}]))
    : undefined;
}
/** The examples that the setup has for a file. */
export const examplesOf = (path: string) => setup.screens?.[path]?.props;
/** Examples for one component, even when the file has several. */
export const componentExamplesOf = (path: string, name: string | undefined) =>
  setup.componentExamples?.[`${path}#${name ?? "default"}`];
/** Values that somebody typed in Studio for the screen. They win over those of the setup. */
export const giveProps = (props: typeof given) => void (given = props);
export function setupOf(path: string): ScreenSetup | undefined {
  if (alone !== undefined) return given && { props: given };
  const own = setup.screens?.[path];
  const usual = own?.render ? undefined : handlers;
  return given || usual
    ? { ...own, props: { ...usual, ...own?.props, ...given } }
    : own;
}

let alone: string | undefined;
/**
 * Shows one component of the file by itself, by its name in the source, instead of the screen. The
 * app's wrapper is still around it, and what the setup says about the screen does not concern it.
 */
export const showAlone = (name: string | undefined) => void (alone = name);

let passing:
  | {
      screen: ComponentType<any>;
      given: typeof given;
      component: ComponentType;
    }
  | undefined;
/**
 * The screen for a setup that renders it on its own. The values that somebody typed win over what
 * it passes there. The same screen with the same values is the same component, so it keeps its state.
 */
export function withGiven(screen: ComponentType<any>): ComponentType<any> {
  if (!given) return screen;
  if (passing?.screen !== screen || passing.given !== given) {
    const props = given;
    passing = {
      screen,
      given,
      component: (own: object) => createElement(screen, { ...own, ...props }),
    };
  }
  return passing.component;
}

export type ScreenModule = Readonly<Record<string, unknown>>;

/** Components with `memo` or `forwardRef` are objects. */
const isComponent = (value: unknown): value is ComponentType =>
  typeof value === "function" ||
  (typeof value === "object" && value !== null && "$$typeof" in value);

const plain = (name: string) => name.replace(/[^\p{L}\d]/gu, "").toLowerCase();

/** The component of a file that Studio shows, or why there is none. */
export function componentOf(
  module: ScreenModule,
  path: string,
): ComponentType | string {
  if (broken) return broken;
  if (alone !== undefined) {
    const { parts, model } = globalThis.__noxScreen ?? {};
    const part = parts?.[alone];
    // Undo can take it out of the file. Studio leaves it then, which is no error of the app.
    if (!part && model?.components?.every((c) => c.name !== alone))
      return () => null;
    return isComponent(part) ? part : `${alone} is not in this file any more.`;
  }
  usual = undefined;
  const named = exportOf(path);
  const own = setupOf(path)?.export;
  const routeOf = (component: unknown) =>
    routes.find((r) => module[r.name ?? "default"] === component);
  if (named !== undefined) {
    const chosen = module[named];
    // What a route needs besides its component is of no use here.
    if (isComponent(chosen)) {
      usual = routeOf(chosen);
      return chosen;
    }
    if (named === own)
      return `The setup shows ${named}, which this file does not export as a component.`;
  }
  if (isComponent(module.default)) {
    usual = routeOf(module.default);
    return module.default;
  }
  // Hooks and helpers are functions too, but only components start with a capital.
  const components = Object.entries(module).filter(
    ([name, value]) => /^[A-Z]/.test(name) && isComponent(value),
  );
  // Modules list their exports by name and not as written, so the name of the file decides first.
  const file = plain(
    path
      .split("/")
      .pop()!
      .replace(/\.tsx$/, ""),
  );
  // A part of the page can come first, and only the page is at an address of the app.
  const [, first] =
    components.find(([name]) => plain(name) === file) ??
    components.find(([, component]) => routeOf(component)) ??
    components[0] ??
    [];
  usual = first ? routeOf(first) : undefined;
  return first
    ? (first as ComponentType)
    : "This file exports no component to show.";
}
