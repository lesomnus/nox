import type { ComponentType, ReactNode } from "react";
import type { UserConfig } from "vite";

/** `nox-studio.config.ts` at the root of an app. Paths are relative to that file. */
export type StudioConfig = {
  /** Only TSX files below this directory can be opened. Default: the directory of this file. */
  root?: string;
  /** Files to offer in the menu of screens. Default: every TSX file. */
  screens?: string | readonly string[];
  /** The screen to start with. Default: the first of `screens`. */
  screen?: string;
  /** A module that default-exports `defineSetup({ … })`. It runs in the browser, around each screen. */
  setup?: string;
  /**
   * The Vite configuration of the app: the path of its file, or the configuration itself. Studio
   * uses the plugins, aliases, styles, variables and proxies, and nothing about ports or builds.
   * Default: `vite.config.*` next to this file.
   */
  vite?: string | UserConfig | false;
  /** Default: 6010, or the next free port. */
  port?: number;
  /** Where the edit server keeps its journal. Default: `.nox-studio` in `root`. */
  stateDir?: string;
};

/** How to show the component of one file. */
export type ScreenSetup = {
  /** The export to show. Default: the default export, or else the first component. */
  export?: string;
  /** Values for the properties that the app passes to it. */
  props?: Readonly<Record<string, unknown>>;
  /** Renders `Screen` in its place, for properties that need hooks. */
  render?: ComponentType<{ Screen: ComponentType<any> }>;
};

export type StudioSetup = {
  /** Providers, a router and a theme that every screen expects around it. */
  wrapper?: ComponentType<{ children: ReactNode }>;
  /** By path from `root`. */
  screens?: Readonly<Record<string, ScreenSetup>>;
};

export function defineConfig(config: StudioConfig): StudioConfig;
export function defineSetup(setup: StudioSetup): StudioSetup;
