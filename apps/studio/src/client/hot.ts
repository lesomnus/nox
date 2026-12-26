type Hot = NonNullable<ImportMeta["hot"]>;
declare global {
  /** Set by the page when it loads Studio as one file, where Vite adds no `import.meta.hot`. */
  var __noxHot: Hot | undefined;
}
/** The connection over which the dev server tells about versions, screens and the app. */
export const hot: Hot | undefined = import.meta.hot ?? globalThis.__noxHot;
