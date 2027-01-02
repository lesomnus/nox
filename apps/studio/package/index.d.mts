import type { ComponentType, ReactNode } from "react";
import type { UserConfig } from "vite";

/**
 * `nox-studio.config.ts`, where Studio is started. The patterns of `screens` and the files in the keys
 * of `components` start from `root`, and every other path from the directory of this file.
 */
export type StudioConfig = {
  /** Only TSX files below this directory can be opened. Default: the directory of this file. */
  root?: string;
  /** Files to offer in the menu of screens, as patterns from `root`. Default: every TSX file. */
  screens?: string | readonly string[];
  /**
   * The screen to start with. Default: the first of `screens` that exports a component, and one with
   * a default export before the others.
   */
  screen?: string;
  /**
   * A module that default-exports `defineSetup({ … })`. It runs in the browser, around each screen.
   * Default: none.
   */
  setup?: string;
  /**
   * The Vite configuration of the app: the path of its file, or the configuration itself. Studio
   * uses the plugins, aliases, styles, variables, workers and proxies, and nothing about ports or
   * builds. Of the headers it takes those for `crossOriginIsolation`.
   * Default: `vite.config.*` next to this file.
   */
  vite?: string | UserConfig | false;
  /** Default: 6010, or the next free port. */
  port?: number;
  /** Where the edit server keeps its journal. Default: `.nox-studio` in `root`. */
  stateDir?: string;
  /**
   * Where the code of the screens may go. `open`: anywhere, as in any browser. `listed`: to the
   * server of Studio, with its proxies, and to `frameHosts`. `same-origin`: only to the server of
   * Studio. The environment variable `NOX_STUDIO_FRAME_NETWORK` wins. Default: `same-origin`, or
   * `listed` if there are `frameHosts`.
   */
  frameNetwork?: "open" | "listed" | "same-origin";
  /** Such as `api.example.com`, `*.example.com` or `localhost:8080`. Only for `listed`. Default: none. */
  frameHosts?: readonly string[];
  /**
   * Cuts Studio and its screens off from other sites, as browsers want it for `SharedArrayBuffer`
   * and threads in WebAssembly. `true` means `require-corp`. Default: what `server.headers` of the
   * Vite configuration say, with `Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy`.
   */
  crossOriginIsolation?: boolean | "require-corp" | "credentialless";
  /**
   * What the screens may use of this machine: `camera`, `microphone`. The browser still asks the
   * person. Without it a page gets a picture that says “Camera”, and silence. Default: nothing.
   */
  devices?: readonly ("camera" | "microphone")[];
  /**
   * Experimental. Reads and writes the classes of Tailwind 4 instead of styles. The environment
   * variable `NOX_STUDIO_TAILWIND`, `1` or `0`, wins. Default: `false`.
   */
  tailwind?: boolean;
  /**
   * What to say about components of the app, by module from `root` and export: `src/ui/card.tsx#Card`,
   * `src/ui/tag.tsx` for a default export, `@acme/ui#Badge`. Those that a screen imports are found
   * without this.
   */
  components?: Readonly<Record<string, ComponentSetup>>;
};

/** How Studio offers one component. Everything not named here comes from its types. */
export type ComponentSetup = {
  /** Its name in the palette. */
  label?: string;
  /** Its section in the palette. Default: `This project`. */
  group?: string;
  /** Properties of a new one, as JSON. */
  props?: Readonly<Record<string, unknown>>;
  /** What it can hold. Default: what the type of its `children` says. */
  children?: "any" | "text" | "none";
  /** The only layers it can be put into, by name. Default: any container. */
  parents?: readonly string[];
  /** Properties that the inspector leaves out. */
  hidden?: readonly string[];
  /** `false` keeps it out of the palette. */
  insert?: false;
  /** Further entries of the palette. `jsx` can use `<{tag}>` for the component, and HTML. */
  presets?: readonly {
    label: string;
    props?: Readonly<Record<string, unknown>>;
    content?: string;
    jsx?: string;
  }[];
};

/** How to show the component of one file. */
export type ScreenSetup = {
  /** The export to show. Default: the default export, or else the first component. */
  export?: string;
  /** Values for the properties that the app passes to it. */
  props?: Readonly<Record<string, unknown>>;
  /** Where it is at first, such as `/assets/a-1`. Default: its route in the router of the app. */
  address?: string;
  /**
   * Renders `Screen` in its place, for properties that need hooks. `props` are those above with the
   * ones of the preview state. The latter reach `Screen` in any case, and win over what it gets here.
   */
  render?: ComponentType<{
    Screen: ComponentType<any>;
    props: Readonly<Record<string, unknown>>;
  }>;
};

/** Where in the app a screen is. The frame has this address before anything is rendered. */
export type ScreenPlace = {
  /** Such as `/assets/a-1?as=Mina`. Without a route it is `/`. */
  path: string;
  /** The route that the router of the app has for it, such as `/assets/:id`. */
  route?: string;
  /** The values in the address, such as `{ id: "a-1" }`. */
  params: Readonly<Record<string, string>>;
  /** Somebody wants to see it with what the app has around its pages. */
  shell: boolean;
};

export type StudioSetup = {
  /**
   * Providers, a router and a theme that every screen expects around it. It starts anew when the
   * place is another one. In a setup with `ScreenRouter`, it goes on with another `place` as long as
   * only the path changes, and what is inside of the `ScreenRouter` starts anew.
   */
  wrapper?: ComponentType<{ children: ReactNode; place: ScreenPlace }>;
  /**
   * What the app has around its pages, such as the navigation. Studio puts it inside of `wrapper`
   * while somebody wants to see it. `true` if `wrapper` does that itself, by `place.shell`.
   */
  shell?: ComponentType<{ children: ReactNode; place: ScreenPlace }> | true;
  /** By path from `root`. */
  screens?: Readonly<Record<string, ScreenSetup>>;
  /**
   * Example props for Edit component, by path from `root` and name in the source, such as
   * `src/links.tsx#NameLink`. JSX and callbacks stay in the frame. The selected use takes priority.
   */
  componentExamples?: Readonly<
    Record<string, Readonly<Record<string, unknown>>>
  >;
};

export function defineConfig(config: StudioConfig): StudioConfig;
export function defineSetup(setup: StudioSetup): StudioSetup;
