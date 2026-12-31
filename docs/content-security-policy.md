# Content Security Policy

What a page with a strict policy has to allow for Nox. A test runs the compiled package under these policies.

```
default-src 'self'
```

This is enough for the default style sheet, the primitives and most components. Nox runs no code from text, loads nothing from another site and adds no `<style>` elements.

| You use                                                                             | Add                                                                                                                                                              |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`FileChip`](file-chip.md), [`SkeletonGroup`](skeleton.md) or the [grain](grain.md) | `img-src 'self' data:`, for small pictures in the style sheet                                                                                                    |
| [`ImageViewer`](image-viewer.md) with a file of the person                          | `img-src 'self' blob:`                                                                                                                                           |
| `@lesomnus/nox/editor`                                                              | `style-src 'self' 'unsafe-inline'`, because Monaco adds style elements. Its workers are files of your build, so `worker-src 'self'` is enough                    |
| HTML that a server renders                                                          | `style-src-attr 'unsafe-inline'`, because the elements then have `style` attributes. In the browser, React sets these values from code, which no policy is about |

If your build puts small files into the code as `data:` addresses, the policy has to allow that as well. Vite does so for files below 4 kB. The fonts of Nox are larger.

## Fonts

`@lesomnus/nox/styles.css` names the files of Geist and Geist Mono next to it, in `dist/fonts`. The browser loads one only when a text needs it, from the origin of your page, so `font-src 'self'` allows them.

An app with fonts of its own can leave them out. This sheet is the same without the `@font-face` rules:

```ts
import "@lesomnus/nox/styles-core.css";
```

```css
:root {
  --ui-font-sans: "Inter", system-ui, sans-serif;
  --ui-font-mono: "JetBrains Mono", ui-monospace, monospace;
}
```

Import one of the two sheets, and not both. With the `nox-source` condition the fonts come with the components, whichever sheet you import.

Vite, and webpack 5 with `css-loader`, take the font files along without any setting. esbuild has to be told what to do with them: `--loader:.woff2=file`. The core sheet needs no loader.
