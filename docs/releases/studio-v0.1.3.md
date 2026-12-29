# Nox Studio 0.1.3

What came after `studio-v0.1.2`, up to `studio-v0.1.3` (`4245172`).

## Added

- **Tidy** — Put values in the quick way and tidy up afterwards. Studio finds raw values that equal a token or come near one, `style` that a component has a property for, defaults, containers that do nothing, values that several layers repeat, and components of the file that nothing uses any more. For a value that no token comes near, such as 41, it names those on both sides. The list groups them, names each layer with its text and shows it on the canvas. It applies what leaves the screen as it is in one step, without a model. The assistant, or an agent that is connected over MCP, does the rest in a draft that says what changed and by how much. See [Tidy](https://github.com/lesomnus/nox/blob/studio-v0.1.3/apps/studio/docs/guide.md#tidy) in the guide.
- **Columns of sections** — A section group takes columns, the width where they stack and their order then, and `/` finds Section columns, Section column, Avatar and Page transition. The arrangement of an image that was called Avatar is Round image.
- **Properties that take any names** — A property of your own component such as `Record<string, number>` gets members in the inspector. Type a name to add one.
- **Marks for changes in other files** — A draft that changes something inside of a component, or a rule of a style sheet, has marks on the layers that look different by it. A click opens the component at the change, or shows the rule. What no layer can show is told in words.
- **Copy and paste properties** — `Ctrl+Alt+C` copies how a layer looks and is laid out, and `Ctrl+Alt+V` gives that to every selected layer in one step, also on another screen. The status bar says what a layer has no property for.
- **Align and distribute with the keyboard** — `Alt+A`, `H` and `D`, `Alt+W`, `V` and `S`, and `Alt+Shift+H` and `V`, as in Figma. Studio changes the alignment of the container, or of a single child, and never writes a position. Where a container cannot do it, the status bar says why.
- **Guides from the rulers** — Drag a line out of a ruler, and edges that you drag stop at it. Guides stay in your browser, for each screen.
- **Opacity with the number keys** — `5` is 50 %, `0` is 100 % and `2` `5` is 25 %, for everything that is selected.
- **`alignSelf`, `justifySelf` and `justifyItems`** in the `style` of an element can be edited in the inspector.
- **Lock and hide layers** — `Ctrl+Shift+L` lets clicks on the canvas go through a layer, and `Ctrl+Shift+H` leaves it out while you design. Both are in Layers and in the menu of a right click. They stay in your browser, and the file does not change.
- The canvas brings the layer into view that a request changed, if it is a single one.
- **Avatar and name** — An arrangement for the first cell of a members table. `/` finds it as "avatar" and "member".
- **Ask before a screen reaches another host** — The first request that is blocked, also of a worker, shows a notice with **Allow this host** and **Keep blocked**. Studio writes your answer to `nox-studio.config.ts`, or shows the lines to paste if the file computes its options. The frames follow without a restart.
- **Network in the bottom bar** — Shows where the code of the screen may go, and changes it: open, only this app, or listed hosts.
- **Checkbox field and Menu field** — Arrangements of a checkbox and of a menu with a label that everybody sees.
- **New components go to the others** — "Create component…" puts the file in the folder that most components of your app are in, shows its path, and offers the folder of the screen too.
- **Broken layouts are noticed** — After an edit, the assistant hears from the page if a word breaks in the middle, something is larger than the room around it, or something is cut off, without taking a picture.
- **Create a setup file** — If `main.tsx` loads style sheets or wraps the app in components that the screens in Studio do not get, Studio says so once and lists it in Issues. **Create a setup file…** shows the file and the line of the configuration before it writes them. The style sheets are copied; the components are listed for you to decide on.
- **Apps without Nox** — Studio groups in a plain `div`, starts a new screen with plain HTML, and lists the elements of HTML and your own components first. It says that the components of Nox need the package.

## Changed

- **Changed default: screens stay with their own app** — The code of a screen reaches only the server of Studio, with the proxies of your Vite configuration, until you allow another host. Before, it could go anywhere. If your screens load fonts, pictures or data from elsewhere, or from an API on another port, Studio asks about these hosts once and writes them to `nox-studio.config.ts`. A project that sets `frameNetwork` is as before. One with only `frameHosts` keeps to that list now. To have the old behavior, set `frameNetwork: "open"`, or start Studio with `NOX_STUDIO_FRAME_NETWORK=open`.
- To make a new component, the assistant asks for the whole file by itself, in one step. To give one a new property, it asks for that component in the same way.
- The assistant can make a property of something that an element does not have yet, such as the weight of a text. Every use looks as before until one sets it.
- If you go on in a conversation with another file open, the assistant is told which file the earlier messages were about.
- The draft of another conversation stands above the messages, so that it does not hide the newest answer.
- An arrow key that cannot move the selected layer says why.
- In Layers, a layer that code decides something about is marked with `< >`. The lock is for layers that you lock.
- A request for more permissions lists only what is new.
- The time of a message is the time that the assistant has worked. The wait for you stands apart.
- The assistant takes no picture while its code may not run, since that would show the version without it.
- Studio follows the light or dark theme of the system until you choose one. **System** in the theme menu goes back to that.
- The same issue in several places is one issue, with its places below it.

## Fixed

- A layer that you insert stays selected when Studio reads the types of your app at that moment. The canvas could go back to the version before it, with nothing or an earlier layer selected.
- A long name of a screen or a layer ends with an ellipsis and never pushes a button out of its panel, also in a narrow window or with a zoomed browser. The same goes for the title of Properties and the files in History.
- A selected layer that is below what Studio draws, which is 20,000 px, says so at the end of the frame instead of having an outline around nothing.
- Shortcuts do not react when another key is held as well, such as Shift+H or Ctrl+Shift+E.
- A notice that a step cannot be undone goes when you open another file, and short messages in the status bar go sooner.
- "Nothing here yet" is below the frame and does not cover **+ Add**.
- With several widths next to each other, the outline of an element that is too wide ends at its frame.
- The status bar no longer says "Release to save" while you drag a rectangle to select.
- A draft that gives a component of the same file a property for its color no longer asks about an address, as long as every use there writes its color out.
- A link, an icon or a badge in the text of a paragraph, a heading or a `span` moves among the words with the arrow keys and by dragging. A drag along the line never takes it out of the paragraph, unless the pointer clearly leaves that.
- A layer whose handlers need nothing else from the screen, such as a Switch or a Dialog that Studio has just inserted, can be cut and pasted into another screen.
- Left and Right move a cell in its table row.
- A draft of which every change was taken back has nothing to save, and taking a change back leaves the code around it as it was.
- "Duplicate" goes to a copy that is out of view, and undoing it selects the original again.
- In a narrow left panel, the buttons at its right edge are no longer cut, such as **New screen** and the lock and the eye of a layer.
- The canvas shows a screen with exactly the styles of the app. Before, an app without Nox got the font size, the margins and the buttons of Nox, and one with it a font size of 14px for text of its own.
- Enter right after an insert is about the new layer and opens its text, however slow the app is. It could go to the layer that was selected before, or do nothing. The layers of a new screen no longer go back a version while its first frame loads.
- Text next to elements has a place like they do. Insert, drag, the arrow keys and Ctrl+[ put an avatar in front of the text of a table cell. Where an element cannot change places, Studio says why.
- The inspector shows what applies because of `props.label ?? "New"` and `props.look || "solid"` in your own component, as it does for a default in its parameters.
- A screen that cannot run, such as one with a wrong import, can be edited. Layers, properties and Tidy follow the file, and Studio says at the top of the canvas that the screen does not run and why.
- Undo is no longer offered for a step in a file that was deleted since. Studio says so instead.
- "Make a property…" on a use of your own component says why it has nothing to offer.
- A handler that Interaction shows is no longer listed a second time under Behavior.
- The bottom bar and its panel say "1 Issue", and the "network" and "project" tags have space before them.
- Esc closes a change that you opened with its mark.
- An error of a draft leads to its line, which is marked, also before the code runs and where no layer starts.
- `react` is imported at the top of a file that has no package or only one, such as Nox, and otherwise where the order of its imports has it. Without an order it goes to the end. Your own imports stay where they are.
- A Form is inserted without the number of columns that it has anyway, and the name of a Setting row does not break in a narrow column.
- Sections next to each other keep their content at the top in "Section columns".
- The arrow keys keep the fraction of a number, such as a default of 0.5.
- A member such as `ünï` is written without quotes, as Prettier does.
- History shows the whole reason why a step cannot be undone.
- An agent that misspells the name of an arrangement, such as `Bage`, is told which one it may have meant.
- The inspector shows the properties of your own components also when Studio reads their types while a screen opens. They could stay missing or locked until a reload.
- The window no longer goes white when you restart Studio. It keeps what it shows, with what is not saved yet, and loads again by itself once Studio answers.
- Two edits of the classes of an element right after each other, also from two windows, no longer undo one another. Studio and the agents now say which classes come and go instead of sending the whole list.
- A property that "Make a property…" gives your own component has its choices and tokens at once, also in a draft of the assistant. Before, the assistant could only set one with a text until you had saved.
- An edit that could not be saved is named, and stays on the screen until you dismiss it, make the same change again, or the file has it anyway. That is also so for a choice or an action whose layer is gone by the time that another window is done. Before, the next edit of something else took the notice away.
- While another window has the file, a choice from a menu or a switch waits as long as it takes, like a value that you type. The field and the status bar say what waits, with a way to cancel it, and the browser asks before you close the window. Before, Studio dropped it after four seconds. New changes are still not taken once the other window has the file for longer than that. Delete, Duplicate, Wrap and the like wait in the same way.
- An element in `orders.map(…)` and a value in braces keep the layout of Prettier when an edit leaves them without room on their line, or gives it back.
- "Take back" on an element whose classes a draft changed takes back those classes only.
- A component of the same file takes something inside as soon as its source has `children`. Before, it could land next to the component while Studio still read the types of the app.
- "Changes in this draft" names every layer that has a mark, also one that was removed, and counts them like the marks do.
- A long line of code stays inside the card of a change.
- A rule of a style sheet that a draft changed can be taken back alone. One that was added goes, and one that was removed comes back where it was.
- A layer that a draft moves past a text of its container has a mark and a dot in Layers, and the mark of a removed layer is at the gap where it was.
- A mark says so if a layer is in another place and different too, and every mark of a removed layer opens its change. A layer with another tag, such as `h4` for `h3`, has one mark that takes back all of it. Imports that nothing needs any more go too.
- A class that the assistant uses has its Tailwind CSS on the canvas and in the assistant's pictures also when the frame was still loading at that moment (experimental setting).
- The errors of a draft stay in sight when it also changes a style sheet. Before, a style sheet in the draft stopped the check of all its files, and the draft had a plain "Save". While the types are still being checked, or if that fails, the button is "Save unchecked" and asks once more.
- A screen recovers from a wrong import as soon as the file is right again, also with Vite 8. Before, every later version failed with the old error until you reloaded the page. "Try again" loads a file again that could not be loaded, and an error that several windows run into is shown once.
- Studio opens although the file that was open last was deleted, moved or cannot be shown. It says why once and shows another screen. A project without a component gets a start page with its files and "New screen", and without a configuration the first file that exports a component is the first screen.
- After a file is deleted, the header and undo say so, and no longer that you can edit it or that it was saved outside Studio.
- A read-only file is no longer replaced without a word. Studio refuses, and "Save anyway" is there for you and never for an agent. The file stays read-only.
- A frame no longer goes back to the version before when two saves come right after each other, such as those of a style sheet and of the screen that uses it.
- A frame that missed an update gets it a moment later. Before, it showed the old version until the next edit.
- What Studio says about a value at some widths only follows a frame that gets another width. It could stay as it was.
- The picture before a request to the assistant has the edit that you made a moment before it. **Pictures** could be missing in Compare if that edit was still being saved.
