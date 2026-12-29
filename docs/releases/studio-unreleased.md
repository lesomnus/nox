# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## Added

- **Apps without Nox.** `F` and `R` draw a `div`, and an empty screen has the same templates as a new one, made of plain HTML. A text that is pasted becomes a `p`.
- **HTML from the clipboard.** Plain HTML with fixed values can be pasted, also through `paste` of the agents. Nothing that runs or loads something gets in, such as a handler, an address or a `url()` in a style.
- **Values for some widths change in place** — **Style sheet** shows the rules inside `@media` under a heading such as "Up to 640px" or "From 768px up", and their values can be edited, in a CSS Module and in plain CSS. If the frame is too wide or too narrow for a rule, its fields say so, and **Show at 800px** changes the width of the frame. A second click returns. Studio makes no new rules for a width. Rules inside `@container`, `@layer` or `@supports`, for `:hover` and nested ones stay locked, and so does a class that two rules for the same query set.
- The line at a field, such as "Also 32px from 768px up, by .card", leads to that rule.
- **Both sides of a width** — The menu at a value that wins over a rule for some widths now has both: "Only above 640px" and "Only up to 640px". The second writes the value into the rule, or into a class such as `md:p-8` if the project has the setting for Tailwind.
- Agents can `set` and `unset` declarations inside `@media` too. `studio_read` lists such a rule with its query as `condition`.

## Changed

- The align keys work in HTML elements that are neither flex nor grid. One element gets margins of `auto` or a text alignment, and all of them together make the container a flex column, in one step. The status bar says what was written.
- **Paste properties** leaves the width and the height as they are. **Paste properties with size** in the menu takes them along to another element of the same component.
- **Paste properties** leaves out what would do nothing, such as a gap in a paragraph, and translates between components and HTML, such as `radius` and `borderRadius`.
- If aligning makes a container narrower, the status bar says so and offers **Fill**.
- The key `0` removes the opacity instead of writing `opacity: 1`, unless a class makes the element transparent.
- A breakpoint of a Stack or a Grid says whose width it is about, "Below 750px of this Stack's own width (now 640px)", and warns if it always applies because the element never gets as wide.
- **+** in a breakpoint has **Padding…**, which says why a breakpoint cannot change it, and leads to a rule for a width in the style sheet or to the assistant.

## Fixed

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
- **Direction** of a Stack says which breakpoint wins over it, as **Gap** and **Align** do.
- **Grid template columns** shows in grey how many columns a class gives, where it said None.
