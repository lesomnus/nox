# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## Added

- **Apps without Nox.** `F` and `R` draw a `div`, and an empty screen has the same templates as a new one, made of plain HTML. A text that is pasted becomes a `p`.
- **HTML from the clipboard.** Plain HTML with fixed values can be pasted, also through `paste` of the agents. Nothing that runs or loads something gets in, such as a handler, an address or a `url()` in a style.

## Fixed

- **Compare widths.** The outline and the handles of a layer that is wider than its frame do not reach over the next frame any more.
- **Pictures in Compare.** A picture of the screen before a request that was not ready in time is not left out any more. Studio says so, and takes it later, as long as the draft changes only this file.
- **Two drafts in a small window.** The draft of another screen takes one line in the Assistant while another one waits as well, and so does its card above the conversation. Both open with a click, and the newest answer stays in view.
