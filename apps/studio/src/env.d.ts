/// <reference types="vite/client" />
declare module "@screen" {
  const Screen: import("react").ComponentType;
  export default Screen;
}
declare module "@studio-nox" {
  /** Whether the app imports Nox. */
  export const usesNox: boolean;
}
declare module "@studio-setup" {
  const setup: import("../package/index.mjs").StudioSetup | undefined;
  export default setup;
}
