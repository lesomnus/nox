# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## Added

- **Studio for any app, without a checkout** — A release has `nox.tgz` and `nox-studio.tgz`, which `npm install` takes by address. The edit server for Linux and macOS is built already, so Rust is only needed on other computers. [Use Studio in your app](../studio.md) says how, with screens, the setup file, data and troubleshooting.
- **Pages at their addresses** — Properties has **Address** while nothing is selected. Studio reads the router of the app, opens a page at its route with its parameters, and **Open file** takes an address such as `/assets/a-1`. If the app goes to another page in Preview, Studio opens that one at the same address.
- **With the app around it** — A switch shows a page inside of the navigation of the app. The setup says with `shell` what that is. `wrapper` gets `place`, with the address, the route and its parameters, and starts anew when the address changes.
- **From a page to its view** — A page that only loads data names the component that draws it, with **Edit …** in Properties. A double-click goes there too. The view opens with the data that the page has at that moment, also from the list of files.
- **Views that need properties** — Studio names them instead of showing the error of the code, leads to a page that uses the view, and fills in examples from the types. **Copy for the setup** makes them those of everybody.
- **Guards and layouts** of the routes are around a page as in the app, if they need no properties.
- **`ScreenRouter`** from `@lesomnus/nox-studio/react-router` gives a page of React Router 7 its route, with the loaders and layouts of the app if it gets the route objects.
- **Preview states with an address** — So that a page can be shown as somebody else, empty or with an error, next to each other.
- **A server inside of the page** — Workers, WebAssembly with threads and the private file system work on the canvas. Studio takes the headers for that from `server.headers` of the Vite configuration, or from the new option `crossOriginIsolation`.
- **Sign-in through a proxy** — The browser keeps the session cookie of a server behind the proxy of Vite. It dropped cookies with `SameSite=Lax` before, which is the usual kind.
- **More components in Insert** — Badge, Stat, Empty state, Alert, List, Media card, Page header, Switch field, Checkbox field and Danger zone, and an arrangement of Figures. What was “Badge” is called “Pill” now, and “Checkbox field” is “Checkbox below a label”.
- **Fields and navigation in Insert** — Number field, Date field, Time field, Date time field, File field, Filter bar, Pagination, Breadcrumbs, Tree, Spinner, Meter and Bar list, and 39 more names for an Icon.
- **Apply a suggestion of Tidy on its own** — Every line that has an answer gets **Apply**, also if it changes the look, and `Enter` on a line applies it and goes on to the next one. Where two values would do, each has a button, such as `lg (16)` and `xl (24)`. A group has **Apply all**. Each is one step for undo. What only the assistant can do has **Ask the assistant** per line and per group.
- **Words that break and what does not fit** — Issues lists them for every width on the canvas, such as "At 320 px, “Visa” breaks in the middle of the word", with a dashed mark on the layer in that frame. With **Compare widths** on, Tidy has them in a group of their own.
- **Apps without Nox.** `F` and `R` draw a `div`, and an empty screen has the same templates as a new one, made of plain HTML. A text that is pasted becomes a `p`.
- **HTML from the clipboard.** Plain HTML with fixed values can be pasted, also through `paste` of the agents. Links and pictures with an address of the app get in as well. Nothing that runs or loads something from elsewhere does, such as a handler or a `url()` in a style, and the message names the element and the property.
- **Make it a link** — In the menu of a text, or with `Ctrl+K` for the words that are selected while you edit it. A file that has the `Link` of its router gets another one of those. A text from code, such as `{name}`, goes into the link as a whole.
- **Screens instead of addresses** — **Go to a page** and links list the screens of the app and fill in the address, from the router or from the name of the file. If a preview goes to one of them, the notice offers **Open**. The list is there for every `href`, such as that of a List item, and for the `to` of a router.
- **Cells of a table** — The menu of a cell selects all cells of its column with the header, of its row, or of the table.
- **Values for some widths change in place** — **Style sheet** shows the rules inside `@media` under a heading such as "Up to 640px" or "From 768px up", and their values can be edited, in a CSS Module and in plain CSS. If the frame is too wide or too narrow for a rule, its fields say so, and **Show at 800px** changes the width of the frame. A second click returns. Rules inside `@container`, `@layer` or `@supports`, for `:hover` and nested ones stay locked, and so does a class that two rules for the same query set.
- The line at a field, such as "Also 32px from 768px up, by .card", leads to that rule.
- **Both sides of a width** — The menu at a value that wins over a rule for some widths now has both: "Only above 640px" and "Only up to 640px". The second writes the value into the rule, or into a class such as `md:p-8` if the project has the setting for Tailwind.
- **A value for some widths, where no rule is yet** — The button in each field of **Style sheet** chooses where the value counts. "Another value up to 640px" writes a second one that only counts there, and "Only up to 640px" moves the value. Studio writes the `@media` if the style sheet does not have it, behind the rule that it changes. It offers the widths that the style sheet uses already, or else that of the frame.
- **New values go to the class** — In an element of HTML with a class, the fields show what its rule says and change it there, so that a phone can have another value. **New values go to** says so, and has **This element only** as the other choice. A value of the element that wins over its class has **Move to .card**, and **Move all to .card** moves all of them, in one step.
- **Every property in a style sheet** — **More…** below a rule adds any property that Studio can edit, also in a rule for some widths. Those with a few values have a menu.
- **Give it a class** — In an app without Nox and Tailwind, an element without a class gets one with a click, in the style sheet that the screen uses, which the button names. The rule takes over what the `style` of the element said. It is one step for undo.
- **Another rule wins here** — A field of **Style sheet** says when another rule or the element itself decides about its value at this width, and leads to that rule. Typing shows nothing on the canvas then. It showed the value and jumped back.
- **A border on one side** — **Sides** under **Border** chooses one line for all sides or one for each. The styles `borderTop`, `borderRight`, `borderBottom` and `borderLeft` can be edited in a style sheet as well.
- Agents can make a rule in a style sheet with `rule`, and take one away with `remove`.
- Agents can `set` and `unset` declarations inside `@media` too. `studio_read` lists such a rule with its query as `condition`.
- **A class without a rule.** Under **Classes**, Studio says "No rule for .card yet" if nothing on the page has one, and **Create .card in page.css** writes an empty rule at the end of the style sheet of the screen. Undo takes it back. Several elements with the same class get one rule for all.
- **One style sheet for a new class** — **Give it a class** and **Create .card in page.css** choose the file by the same rule: what the screen and the elements next to this one take their classes from, or else the nearest file. A reset or the styles of the whole app come last. Without any, both say so and offer **Ask the assistant**.

## Changed

- **Double-click a text of a component** — It edits the text under the pointer, such as the number of a Stat. It was always the title or the label. Where Studio cannot tell which property is meant, it goes to the field in Properties. `Enter` edits the first text of a component of the app as well, whatever the property is called.
- **Create component…** is grey for what only one component can be in, such as an item of a List, and says why.
- A `label` with `for` and its field with that `id` can be pasted next to each other.
- **Faster** — A choice in the inspector shows on the canvas in about 0.1 s on a screen with 500 layers, before the file has it, and so does text while you type it. Saving it takes about a quarter of a second there. Studio starts in about half the time, and so does another window.
- Escape in a dialog leads back to the button that opened it, and in the menu of a layer back to that layer.
- In the list of `/`, what cannot go in where you are is never what Enter takes. It stays in the list and says why.
- The align keys work in HTML elements that are neither flex nor grid. One element gets margins of `auto` or a text alignment, and all of them together make the container a flex column, in one step. The status bar says what was written.
- **Paste properties** leaves the width and the height as they are. **Paste properties with size** in the menu takes them along to another element of the same component.
- **Paste properties** leaves out what would do nothing, such as a gap in a paragraph, and translates between components and HTML, such as `radius` and `borderRadius`.
- If aligning makes a container narrower, the status bar says so and offers **Fill**.
- The key `0` removes the opacity instead of writing `opacity: 1`, unless a class makes the element transparent.
- A breakpoint of a Stack or a Grid says whose width it is about, "Below 750px of this Stack's own width (now 640px)", and warns if it always applies because the element never gets as wide.
- **+** in a breakpoint has **Padding…**, which says why a breakpoint cannot change it, and leads to a rule for a width in the style sheet or to the assistant.
- What there is to know when a project opens is in one line above the canvas, with **Show** to open it. Before, the notices about the network and the setup file covered the upper half of the screen.
- The notice about the network says what the screen wants from each place, such as a picture, a font or data, and what is missing if it stays blocked. It counts every place that it lists.

- **Only up to 640px** and **Only above 640px** are one step for undo when they move a value from the element into its class. They were two.
- Rules for the same widths are under one heading, also if their queries are written in different ways, and are told apart as "1st rule" and "2nd rule".
- A locked rule such as `.grid:hover` says that it is "A rule for :hover".
- The menu for where a value counts offers a width that includes that of the frame, and says which ones do not apply there and what a value replaces.
- A rule and a media query that lose their last value go away.
- **Another rule wins here** names the rule that the browser uses, also if Studio cannot edit it, such as `main.title`.
- A color that is typed into **Border** changes only the color. It removed the line.
- **Give it a class** and **Create .card** keep the keyboard, which goes on in the new rule.
- **Border collapse** is there for tables.
- A draft lists each rule of a style sheet once.
- The changes of a draft in a style sheet say when they count, such as "Changed .grid up to 640px", instead of the code of the query.
- The fields of a flex container and of a grid show as soon as the `display` of an HTML element is one of them. They were behind **More**.
- A selected element that a rule hides says so, "Hidden at this width by .menu, up to 640px", instead of "0 × 0".

## Fixed

- A page that throws in one window does not put its error over the same page in another one, where it can have another address.
- Issues does not miss a main heading that a component such as `PageHeader` draws, and does not take the handle of a scroll bar for something past the right edge, or an element in `columns` of a `ResourceTable` for one in a wrong place.
- **On a slow connection**, the selection stays after **Discard** and after a click that follows Escape in a drag, undo says why a step is gone that somebody saved over, a second element from `/` goes in where the first one did, and a file that was saved outside during an edit is free again at once instead of after a minute.
- A value that a component throws with counts as a problem once it is in the file. Before, undoing it could leave "This version could not render" there although the canvas showed the version that works.
- An edit that is saved is not made a second time if Studio restarts right after it. That could overwrite what somebody else saved meanwhile.
- **Redo over several files** — Redo repeats the steps of a screen and its style sheets in the order in which they were taken back, also after a restart. A new edit in one of them ends what could be redone in all of them.
- A `url()` in a property of a Nox component is refused when it is pasted, as in plain HTML.
- If Studio restarts while an action waits for the connection, it says afterwards that this was not done.
- What goes into an element whose text was emptied takes the place of the `{""}` there.
- A link that is dragged into another paragraph gets a space next to a word.
- The Form template without Nox connects each label with its field, and the table of the List template has the heading as its name, so both follow a new text.
- Placeholders, small print, links and the colors of code have a contrast of 4.5:1 or more in both themes.
- A screen reader hears the size of the panels on the right and at the bottom, which was a negative number.
- The tab Components does not touch the button next to it at 200% zoom.
- In an app without Nox, the list of `/` says which entries add `@lesomnus/nox`, as the tab Components does.
- With several widths next to each other, all of them stay in view when you change one.
- A draft in an app without a `tsconfig.json` says that its types are not checked, or only without strict rules.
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
- **Compare widths.** The outline of a layer that is wider than its frame does not reach over the next frame any more. Only the handles for its size stay at its real edges.
- **Pictures in Compare.** A picture of the screen before a request that was not ready in time is not left out any more. Studio says so, and takes it later, as long as the draft changes only this file.
- **Two drafts in a small window.** The draft of another screen takes one line in the Assistant while another one waits as well, and so does its card above the conversation. Both open with a click, and the newest answer stays in view.
- **Delete while another window saves.** If the layer is gone by the time the file is free, Studio says that it was gone already instead of nothing. It is no error, so no message has to be closed.
- **A lost connection.** An action from the first moment, before Studio says that it is disconnected, waits up to ten seconds for the connection. The status bar names it and has **Cancel**. Before, a busy computer that needed longer than that moment refused it.
- **A class that a draft removed.** If a draft takes a class out of a CSS Module and its code still uses it, the errors of the draft name both.
- A notice that something cannot be undone goes by itself. History still says it.
- **Direction** of a Stack says which breakpoint wins over it, as **Gap** and **Align** do.
- **Grid template columns** shows in grey how many columns a class gives, where it said None.
- A mistake in `nox-studio.config.ts` that you save while Studio runs is told in the page, with the line, and in **Issues**. Before, only the terminal had it. Studio goes on with the last settings that worked.
- If the file of a window is gone, Studio opens the `screen` of the configuration, or else one that could be drawn. It could open one that does not run.
- A text that is higher than its box, or that a page without scrolling cuts off at the bottom, is an issue as well. The assistant hears of the second as `cut_off_bottom`.
- The buttons of the marks for layout problems stand beside the frame. They covered the text above or beside a layer.
- A long word does not make the list of **Tidy** wider than the panel any more, which cut off its buttons.
- The line above the canvas says "1 more notice" instead of "+1 more", which read like another place to load from. It stays open after an answer while another notice waits for one.
- A setting that Studio does not know in `nox-studio.config.ts`, such as `frameNetwrok`, is told in the page and in **Issues**, with the one that is meant. So is a `setup` file that does not exist. It no longer keeps Studio from starting, and is used as soon as it is there.
- Typing the text or a value of a layer stays smooth on a screen with thousands of layers and with several widths next to each other. Each key measured the whole screen before.
- More than 200 layers get a value, go away or are tidied up in one step, which one undo takes back. Studio said that a batch must have 1 to 200 edits.
- **Tidy** keeps the keyboard while an edit is saved, also on a large screen, and its count goes down once for each edit. The next Enter could change the layers of the canvas.
- How many elements use a class of plain CSS is there at once, also in a large project.
- An **Apply** of **Tidy** takes its row off the list at once, and the count only goes down. On a screen with 500 layers that took more than half a second, and the count went up in between.
- **Copy properties** takes the tone, the dot and other looks of a component along. An Alert had "no properties to copy".
- The inspector shows the description, the value and other texts of a component under **Content**, and its tone, its size and its dot under **Appearance**. They were under **Behavior**, most of them behind **More**.
- A setting in `nox-studio.config.ts` with a value of the wrong type, such as `screens: 5`, is told in the page and in **Issues**, with what it takes. The rest of the file counts.
- The window cannot be scrolled sideways any more, which moved all of Studio by a few pixels.
- The name fields of the dialogs show the same focus, and Enter in the name of a preview state applies it.
