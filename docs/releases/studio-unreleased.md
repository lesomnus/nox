# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## Changed

- The align keys work in HTML elements that are neither flex nor grid. One element gets margins of `auto` or a text alignment, and all of them together make the container a flex column, in one step. The status bar says what was written.
- **Paste properties** leaves the width and the height as they are. **Paste properties with size** in the menu takes them along to another element of the same component.
- **Paste properties** leaves out what would do nothing, such as a gap in a paragraph, and translates between components and HTML, such as `radius` and `borderRadius`.
- If aligning makes a container narrower, the status bar says so and offers **Fill**.
- The key `0` removes the opacity instead of writing `opacity: 1`, unless a class makes the element transparent.

## Fixed

- What you insert goes into a component of another file right after that component got its content as a property. Studio reads from the source what a component takes, also after a change in the Code panel or in another program, and no longer waits for the types of the app. The inspector has the new properties at once as well, and loses those that are gone.
- If only the types of the app can tell what a component takes and they are being read again, an insert waits for them for up to five seconds, and the status bar says so. It went next to the component before.
- The arrow keys move the last of several elements past the end of a sentence. It said "This position does not exist." if only a space was between two of them.
- A link that is dragged from one paragraph into another lands among the words under the pointer, also if the paragraph has nothing but words. It landed between the paragraphs.
- Every new import of a package goes to the other packages, above the files of the app, and in the order of their names if the file has that. Only `react` did.
- The preview keeps what somebody did in it when another program empties the file for a moment to write it. Studio showed the empty file in between.
- Section columns can be cut and pasted into another screen.
- An element that was locked or hidden while designing is so again after it is deleted and the deletion is undone.
- Messages call an element what Layers calls it, instead of the path of its file.
- An arrow key on the only element of a container says that it is alone there.
- A message about one action goes away once the next one has worked.
- A single rule in `below` stays a single one when it is pasted.
