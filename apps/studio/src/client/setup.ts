import { createElement, type ComponentType } from "react";
import type { ScreenSetup, StudioSetup } from "../../package/index.mjs";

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
let given: Readonly<Record<string, unknown>> | undefined;
/** Values that somebody typed in Studio for the screen. They win over those of the setup. */
export const giveProps = (props: typeof given) => void (given = props);
export function setupOf(path: string): ScreenSetup | undefined {
  if (alone !== undefined) return given && { props: given };
  const own = setup.screens?.[path];
  return given ? { ...own, props: { ...own?.props, ...given } } : own;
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
  const named = setupOf(path)?.export;
  if (named !== undefined) {
    const chosen = module[named];
    return isComponent(chosen)
      ? chosen
      : `The setup shows ${named}, which this file does not export as a component.`;
  }
  if (isComponent(module.default)) return module.default;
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
  const [, first] =
    components.find(([name]) => plain(name) === file) ?? components[0] ?? [];
  return first
    ? (first as ComponentType)
    : "This file exports no component to show.";
}
