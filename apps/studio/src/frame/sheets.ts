import { stylesNow } from "../client/fresh";
import { sumOf } from "../client/sum";

/** Vite names each style sheet that a module adds. */
const sheets = () =>
  document.querySelectorAll<HTMLStyleElement>("style[data-vite-dev-id]");
const HIDDEN = "not all";
export const someHidden = () => [...sheets()].some((s) => s.media === HIDDEN);

/**
 * Keeps the style sheets that a screen needs, and turns off those that only another screen
 * brought along. They stay in the page, because a module adds its sheet only once. A sheet that is
 * at another place than in a page that loads anew would win over other rules, so it moves.
 */
export function showStyles(needed: readonly string[]) {
  const places = new Map(needed.map((name, index) => [name, index]));
  const shown: HTMLStyleElement[] = [];
  for (const sheet of sheets()) {
    const isNeeded = places.has(sheet.dataset.viteDevId!);
    const media = isNeeded ? "" : HIDDEN;
    if (sheet.media !== media) sheet.media = media;
    if (isNeeded) shown.push(sheet);
  }
  const placeOf = (sheet: HTMLStyleElement) =>
    places.get(sheet.dataset.viteDevId!)!;
  const wanted = [...shown].sort((a, b) => placeOf(a) - placeOf(b));
  // The browser reads a sheet again that moves, so as few as possible do.
  wanted.forEach((sheet, index) => {
    if (shown[index] === sheet) return;
    shown.splice(shown.indexOf(sheet), 1);
    shown.splice(index, 0, sheet);
    const before = wanted[index - 1];
    if (before) before.after(sheet);
    else wanted[index + 1].before(sheet);
  });
}

let running: Promise<void> | undefined;
/**
 * Loads the style sheets again that the page has in an older version. Vite sends a change once: a
 * page that is still loading misses it, and of two that come right after each other, the first can
 * arrive last. Nothing would tell the page afterwards.
 */
export function refreshStyles(path: () => string): Promise<void> {
  // One that is under way can have asked before the last change.
  const next = (running ?? Promise.resolve()).then(() => load(path()));
  const mine = next.finally(() => {
    if (running === mine) running = undefined;
  });
  return (running = mine);
}
async function load(path: string) {
  for (let turn = 0; turn < 3; turn++) {
    const now = await stylesNow(path).catch(() => []);
    const texts = new Map(
      [...sheets()].map((s) => [s.dataset.viteDevId!, s.textContent ?? ""]),
    );
    const old = now.filter(({ id, sum }) => {
      const text = texts.get(id);
      return text !== undefined && sumOf(text) !== sum;
    });
    if (!old.length) return;
    // A browser runs a module once for each address. This one is as Vite's own.
    const time = Date.now() + turn;
    await Promise.all(
      old.map(({ url }) =>
        import(
          /* @vite-ignore */ `${url}${url.includes("?") ? "&" : "?"}t=${time}`
        ).catch(() => {}),
      ),
    );
  }
}
