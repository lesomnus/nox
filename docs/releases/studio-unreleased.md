# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## Changed

- **Faster** — A choice in the inspector shows on the canvas in about 0.1 s on a screen with 500 layers, before the file has it, and so does text while you type it. Saving it takes about a quarter of a second there. Studio starts in about half the time, and so does another window.
- Escape in a dialog leads back to the button that opened it, and in the menu of a layer back to that layer.
- In the list of `/`, what cannot go in where you are is never what Enter takes. It stays in the list and says why.

## Fixed

- A drag starts with less of a stutter on a large screen.
- Placeholders, small print, links and the colors of code have a contrast of 4.5:1 or more in both themes.
- A screen reader hears the size of the panels on the right and at the bottom, which was a negative number.
- The tab Components does not touch the button next to it at 200% zoom.
- In an app without Nox, the list of `/` says which entries add `@lesomnus/nox`, as the tab Components does.
- With several widths next to each other, all of them stay in view when you change one.
- A draft in an app without a `tsconfig.json` says that its types are not checked, or only without strict rules.
