# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## Added

- **Apps without Nox.** `F` and `R` draw a `div`, and an empty screen has the same templates as a new one, made of plain HTML. A text that is pasted becomes a `p`.
- **HTML from the clipboard.** Plain HTML with fixed values can be pasted, also through `paste` of the agents. Nothing that runs or loads something gets in, such as a handler, an address or a `url()` in a style.

## Changed

- **Faster** — A choice in the inspector shows on the canvas in about 0.1 s on a screen with 500 layers, before the file has it, and so does text while you type it. Saving it takes about a quarter of a second there. Studio starts in about half the time, and so does another window.
- Escape in a dialog leads back to the button that opened it, and in the menu of a layer back to that layer.
- In the list of `/`, what cannot go in where you are is never what Enter takes. It stays in the list and says why.
- The align keys work in HTML elements that are neither flex nor grid. One element gets margins of `auto` or a text alignment, and all of them together make the container a flex column, in one step. The status bar says what was written.
- **Paste properties** leaves the width and the height as they are. **Paste properties with size** in the menu takes them along to another element of the same component.
- **Paste properties** leaves out what would do nothing, such as a gap in a paragraph, and translates between components and HTML, such as `radius` and `borderRadius`.
- If aligning makes a container narrower, the status bar says so and offers **Fill**.
- The key `0` removes the opacity instead of writing `opacity: 1`, unless a class makes the element transparent.

## Fixed

- Placeholders, small print, links and the colors of code have a contrast of 4.5:1 or more in both themes.
- A screen reader hears the size of the panels on the right and at the bottom, which was a negative number.
- The tab Components does not touch the button next to it at 200% zoom.
- In an app without Nox, the list of `/` says which entries add `@lesomnus/nox`, as the tab Components does.
- With several widths next to each other, all of them stay in view when you change one.
- A draft in an app without a `tsconfig.json` says that its types are not checked, or only without strict rules.
- An element that was locked or hidden while designing is so again after it is deleted and the deletion is undone.
- Messages call an element what Layers calls it, instead of the path of its file.
- An arrow key on the only element of a container says that it is alone there.
- A message about one action goes away once the next one has worked.
- A single rule in `below` stays a single one when it is pasted.
- **Compare widths.** The outline and the handles of a layer that is wider than its frame do not reach over the next frame any more.
- **Pictures in Compare.** A picture of the screen before a request that was not ready in time is not left out any more. Studio says so, and takes it later, as long as the draft changes only this file.
- **Two drafts in a small window.** The draft of another screen takes one line in the Assistant while another one waits as well, and so does its card above the conversation. Both open with a click, and the newest answer stays in view.
- **Delete while another window saves.** If the layer is gone by the time the file is free, Studio says that it was gone already instead of nothing. It is no error, so no message has to be closed.
- **A lost connection.** An action from the first moment, before Studio says that it is disconnected, waits up to ten seconds for the connection. The status bar names it and has **Cancel**. Before, a busy computer that needed longer than that moment refused it.
- **A class that a draft removed.** If a draft takes a class out of a CSS Module and its code still uses it, the errors of the draft name both.
