# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## Added

- **Apply a suggestion of Tidy on its own** — Every line that has an answer gets **Apply**, also if it changes the look, and `Enter` on a line applies it and goes on to the next one. Where two values would do, each has a button, such as `lg (16)` and `xl (24)`. A group has **Apply all**. Each is one step for undo. What only the assistant can do has **Ask the assistant** per line and per group.
- **Words that break and what does not fit** — Issues lists them for every width on the canvas, such as "At 320 px, “Visa” breaks in the middle of the word", with a dashed mark on the layer in that frame. With **Compare widths** on, Tidy has them in a group of their own.
- **Apps without Nox.** `F` and `R` draw a `div`, and an empty screen has the same templates as a new one, made of plain HTML. A text that is pasted becomes a `p`.
- **HTML from the clipboard.** Plain HTML with fixed values can be pasted, also through `paste` of the agents. Nothing that runs or loads something gets in, such as a handler, an address or a `url()` in a style.

## Changed

- The align keys work in HTML elements that are neither flex nor grid. One element gets margins of `auto` or a text alignment, and all of them together make the container a flex column, in one step. The status bar says what was written.
- **Paste properties** leaves the width and the height as they are. **Paste properties with size** in the menu takes them along to another element of the same component.
- **Paste properties** leaves out what would do nothing, such as a gap in a paragraph, and translates between components and HTML, such as `radius` and `borderRadius`.
- If aligning makes a container narrower, the status bar says so and offers **Fill**.
- The key `0` removes the opacity instead of writing `opacity: 1`, unless a class makes the element transparent.

## Fixed

- An element that was locked or hidden while designing is so again after it is deleted and the deletion is undone.
- Messages call an element what Layers calls it, instead of the path of its file.
- An arrow key on the only element of a container says that it is alone there.
- A message about one action goes away once the next one has worked.
- A single rule in `below` stays a single one when it is pasted.
- **Compare widths.** The outline of a layer that is wider than its frame does not reach over the next frame any more. Only the handles for its size stay at its real edges.
- **Pictures in Compare.** A picture of the screen before a request that was not ready in time is not left out any more. Studio says so, and takes it later, as long as the draft changes only this file.
- **Two drafts in a small window.** The draft of another screen takes one line in the Assistant while another one waits as well, and so does its card above the conversation. Both open with a click, and the newest answer stays in view.
- **Delete while another window saves.** If the layer is gone by the time the file is free, Studio says that it was gone already instead of nothing. It is no error, so no message has to be closed.
- **A lost connection.** An action from the first moment, before Studio says that it is disconnected, waits up to ten seconds for the connection. The status bar names it and has **Cancel**. Before, a busy computer that needed longer than that moment refused it.
- **A class that a draft removed.** If a draft takes a class out of a CSS Module and its code still uses it, the errors of the draft name both.
- A notice that something cannot be undone goes by itself. History still says it.
