/** Vite names each style sheet that a module adds. */
const sheets = () =>
  document.querySelectorAll<HTMLStyleElement>("style[data-vite-dev-id]");
const HIDDEN = "not all";
export const someHidden = () => [...sheets()].some((s) => s.media === HIDDEN);

/**
 * Keeps the style sheets that a screen needs, and turns off those that only another screen
 * brought along. They stay in the page, because a module adds its sheet only once.
 */
export function showStyles(needed: readonly string[]) {
  const names = new Set(needed);
  for (const sheet of sheets()) {
    const media = names.has(sheet.dataset.viteDevId!) ? "" : HIDDEN;
    if (sheet.media !== media) sheet.media = media;
  }
}
