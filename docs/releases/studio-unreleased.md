# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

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
