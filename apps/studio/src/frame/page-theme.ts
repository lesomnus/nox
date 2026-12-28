import type { FrameState } from "./protocol";

type Theme = FrameState["theme"];
const root = document.documentElement;

const pixel = document.createElement("canvas").getContext("2d", {
  willReadFrequently: true,
});
/** Whether the page is light or dark, if the page itself says so. */
function lookOfPage(): Theme | undefined {
  if (!pixel) return;
  for (const node of [document.body, root]) {
    const { backgroundColor } = getComputedStyle(node);
    pixel.clearRect(0, 0, 1, 1);
    pixel.fillStyle = backgroundColor;
    pixel.fillRect(0, 0, 1, 1);
    const [r, g, b, alpha] = pixel.getImageData(0, 0, 1, 1).data;
    if (alpha < 128) continue;
    return 0.299 * r + 0.587 * g + 0.114 * b > 127 ? "light" : "dark";
  }
}
const set = (
  ui: string | undefined,
  theme: string | undefined,
  way: string,
) => {
  const names = { "data-ui-theme": ui, "data-theme": theme };
  for (const [name, value] of Object.entries(names))
    if (value === undefined) root.removeAttribute(name);
    else root.setAttribute(name, value);
  root.style.colorScheme = way;
};

/** For an app without Nox, which looks as it does by itself until somebody chooses a theme. */
export function dressPage(theme: Theme | undefined) {
  // What the app says about itself stays.
  if (theme === dressed) return;
  dressed = theme;
  set(undefined, theme, theme ?? "");
}
let dressed: Theme | undefined;

/**
 * The theme for the components on a page. An app can have a page that is always light, or always
 * dark, whatever Studio looks like, and its components have to be readable there.
 */
export function themeForPage(wanted: Theme): Theme {
  const { uiTheme, theme } = root.dataset;
  const { colorScheme } = root.style;
  const isSet = uiTheme === wanted && theme === wanted;
  // What the page looks like in this theme. Nobody sees the change.
  if (!isSet) set(wanted, wanted, wanted);
  const look = lookOfPage();
  if (!isSet) set(uiTheme, theme, colorScheme);
  return look ?? wanted;
}
